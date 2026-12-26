use base64::Engine as _;
use reqwest::Proxy;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::Duration;

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DictWordForm {
    pub name: String,
    pub value: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DictPhraseItem {
    pub expression: String,
    pub meaning_zh: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DictSentenceItem {
    pub en: String,
    pub zh: String,
    pub source: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DictEnglishDef {
    pub pos: String,
    pub definitions: Vec<String>,
    pub synonyms: Vec<String>,
    pub antonyms: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct OnlineDictResult {
    pub word: String,
    pub uk_phonetic: String,
    pub us_phonetic: String,
    pub exam_tags: Vec<String>,
    pub zh_definitions: Vec<String>,
    pub en_definitions: Vec<DictEnglishDef>,
    pub word_forms: Vec<DictWordForm>,
    pub phrases: Vec<DictPhraseItem>,
    pub sentences: Vec<DictSentenceItem>,
    pub synonyms: Vec<String>,
    pub antonyms: Vec<String>,
    pub sources: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DictSuggestItem {
    pub entry: String,
    pub explain: String,
}

fn percent_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 2);
    for b in input.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            b' ' => out.push_str("%20"),
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

fn strip_html_tags(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut in_tag = false;
    for ch in raw.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out.replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .trim()
        .to_string()
}

fn build_dict_client(proxy_url: Option<&str>, timeout_secs: u64) -> Result<reqwest::Client, String> {
    let mut builder = reqwest::Client::builder()
        .timeout(Duration::from_secs(timeout_secs))
        .connect_timeout(Duration::from_secs(6))
        .user_agent("Mozilla/5.0 (X11; Linux x86_64) EngStudy/1.0");
    if let Some(p) = proxy_url {
        let trimmed = p.trim();
        if !trimmed.is_empty() {
            if let Ok(proxy) = Proxy::all(trimmed) {
                builder = builder.proxy(proxy);
            }
        }
    }
    builder
        .build()
        .map_err(|e| format!("创建词典 HTTP 客户端失败: {e}"))
}

async fn fetch_youdao_json(client: &reqwest::Client, query: &str) -> Option<Value> {
    let enc = percent_encode(query);
    let url = format!("https://dict.youdao.com/jsonapi?q={enc}&doctype=json");
    let resp = client.get(&url).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    resp.json::<Value>().await.ok()
}

async fn fetch_freedict_json(client: &reqwest::Client, query: &str) -> Option<Value> {
    // Free Dictionary API 主要支持单词和部分短语
    if query.chars().any(|c| !c.is_ascii()) {
        return None;
    }
    let enc = percent_encode(query);
    let url = format!("https://api.dictionaryapi.dev/api/v2/entries/en/{enc}");
    let resp = client.get(&url).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    resp.json::<Value>().await.ok()
}

fn push_unique(vec: &mut Vec<String>, item: String, max_len: usize) {
    let trimmed = item.trim().to_string();
    if trimmed.is_empty() || vec.len() >= max_len {
        return;
    }
    if !vec.iter().any(|x| x.eq_ignore_ascii_case(&trimmed)) {
        vec.push(trimmed);
    }
}

#[tauri::command]
pub async fn lookup_dictionary_online(
    query: String,
    proxy_url: Option<String>,
) -> Result<OnlineDictResult, String> {
    let cleaned = query.trim().to_string();
    if cleaned.is_empty() {
        return Err("请输入要查询的英文单词、词组或中文".to_string());
    }

    // 有道国内直连最快；FreeDict 可选走用户代理
    let direct_client = build_dict_client(None, 8)?;
    let proxy_client = build_dict_client(proxy_url.as_deref(), 8).unwrap_or_else(|_| direct_client.clone());

    let (yd_opt, fd_opt) = tokio::join!(
        fetch_youdao_json(&direct_client, &cleaned),
        fetch_freedict_json(&proxy_client, &cleaned),
    );

    let mut result = OnlineDictResult {
        word: cleaned.clone(),
        uk_phonetic: String::new(),
        us_phonetic: String::new(),
        exam_tags: Vec::new(),
        zh_definitions: Vec::new(),
        en_definitions: Vec::new(),
        word_forms: Vec::new(),
        phrases: Vec::new(),
        sentences: Vec::new(),
        synonyms: Vec::new(),
        antonyms: Vec::new(),
        sources: Vec::new(),
    };

    if let Some(yd) = yd_opt {
        let mut matched_yd = false;

        // 1. ec 英汉基础释义、音标、词态、考纲标签
        if let Some(ec) = yd.get("ec") {
            if let Some(tags) = ec.get("exam_type").and_then(|v| v.as_array()) {
                for t in tags {
                    if let Some(s) = t.as_str() {
                        push_unique(&mut result.exam_tags, s.to_string(), 8);
                    }
                }
            }
            if let Some(word_obj) = ec.get("word").and_then(|v| v.as_array()).and_then(|a| a.first()) {
                if let Some(rp) = word_obj
                    .get("return-phrase")
                    .and_then(|v| v.get("l"))
                    .and_then(|v| v.get("i"))
                    .and_then(|v| v.as_str())
                {
                    if !rp.trim().is_empty() {
                        result.word = rp.trim().to_string();
                    }
                }
                if let Some(uk) = word_obj.get("ukphone").and_then(|v| v.as_str()) {
                    result.uk_phonetic = uk.trim().to_string();
                }
                if let Some(us) = word_obj.get("usphone").and_then(|v| v.as_str()) {
                    result.us_phonetic = us.trim().to_string();
                }
                if let Some(trs) = word_obj.get("trs").and_then(|v| v.as_array()) {
                    for tr in trs {
                        if let Some(arr) = tr.get("tr").and_then(|v| v.as_array()) {
                            for sub in arr {
                                if let Some(items) = sub
                                    .get("l")
                                    .and_then(|v| v.get("i"))
                                    .and_then(|v| v.as_array())
                                {
                                    for it in items {
                                        if let Some(s) = it.as_str() {
                                            push_unique(&mut result.zh_definitions, s.to_string(), 10);
                                            matched_yd = true;
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                if let Some(wfs) = word_obj.get("wfs").and_then(|v| v.as_array()) {
                    for w in wfs {
                        if let Some(wf) = w.get("wf") {
                            let name = wf.get("name").and_then(|v| v.as_str()).unwrap_or("").trim();
                            let value = wf.get("value").and_then(|v| v.as_str()).unwrap_or("").trim();
                            if !name.is_empty() && !value.is_empty() {
                                result.word_forms.push(DictWordForm {
                                    name: name.to_string(),
                                    value: value.to_string(),
                                });
                            }
                        }
                    }
                }
            }
        }

        // 1b. ce 汉英反查支持
        if result.zh_definitions.is_empty() {
            if let Some(ce_words) = yd
                .get("ce")
                .and_then(|v| v.get("word"))
                .and_then(|v| v.as_array())
            {
                for cw in ce_words.iter().take(4) {
                    if let Some(trs) = cw.get("trs").and_then(|v| v.as_array()) {
                        for tr in trs.iter().take(4) {
                            if let Some(arr) = tr.get("tr").and_then(|v| v.as_array()) {
                                for sub in arr {
                                    if let Some(items) = sub
                                        .get("l")
                                        .and_then(|v| v.get("i"))
                                        .and_then(|v| v.as_array())
                                    {
                                        let mut parts: Vec<String> = Vec::new();
                                        for it in items {
                                            if let Some(s) = it.as_str() {
                                                parts.push(s.trim().to_string());
                                            } else if let Some(s) = it.get("#text").and_then(|x| x.as_str()) {
                                                parts.push(s.trim().to_string());
                                            }
                                        }
                                        let joined = parts.join(" ").trim().to_string();
                                        if !joined.is_empty() {
                                            push_unique(&mut result.zh_definitions, joined, 8);
                                            matched_yd = true;
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // 2. phrs / web_trans 短语搭配
        if let Some(phrs) = yd.get("phrs").and_then(|v| v.get("phrs")).and_then(|v| v.as_array()) {
            for p in phrs.iter().take(8) {
                if let Some(po) = p.get("phr") {
                    let head = po
                        .get("headword")
                        .and_then(|v| v.get("l"))
                        .and_then(|v| v.get("i"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .trim();
                    let trans = po
                        .get("trs")
                        .and_then(|v| v.as_array())
                        .and_then(|a| a.first())
                        .and_then(|v| v.get("tr"))
                        .and_then(|v| v.get("l"))
                        .and_then(|v| v.get("i"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .trim();
                    if !head.is_empty() && !trans.is_empty() {
                        result.phrases.push(DictPhraseItem {
                            expression: head.to_string(),
                            meaning_zh: trans.to_string(),
                        });
                        matched_yd = true;
                    }
                }
            }
        }

        if let Some(wt_arr) = yd
            .get("web_trans")
            .and_then(|v| v.get("web-translation"))
            .and_then(|v| v.as_array())
        {
            for item in wt_arr.iter().take(8) {
                let key = item.get("key").and_then(|v| v.as_str()).unwrap_or("").trim();
                let vals: Vec<String> = item
                    .get("trans")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|t| t.get("value").and_then(|v| v.as_str()))
                            .take(3)
                            .map(|s| s.trim().to_string())
                            .collect()
                    })
                    .unwrap_or_default();
                let meaning = vals.join("；");
                if !key.is_empty() && !meaning.is_empty() {
                    if key.eq_ignore_ascii_case(&cleaned) {
                        if result.zh_definitions.is_empty() {
                            push_unique(&mut result.zh_definitions, meaning.clone(), 8);
                        }
                    } else if result.phrases.len() < 10
                        && !result.phrases.iter().any(|p| p.expression.eq_ignore_ascii_case(key))
                    {
                        result.phrases.push(DictPhraseItem {
                            expression: key.to_string(),
                            meaning_zh: meaning,
                        });
                    }
                    matched_yd = true;
                }
            }
        }

        // 3. blng_sents_part 双语例句
        if let Some(pairs) = yd
            .get("blng_sents_part")
            .and_then(|v| v.get("sentence-pair"))
            .and_then(|v| v.as_array())
        {
            for p in pairs.iter().take(4) {
                let en = p
                    .get("sentence")
                    .and_then(|v| v.as_str())
                    .map(strip_html_tags)
                    .unwrap_or_default();
                let zh = p
                    .get("sentence-translation")
                    .and_then(|v| v.as_str())
                    .map(strip_html_tags)
                    .unwrap_or_default();
                let source = p
                    .get("source")
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty());
                if !en.is_empty() && !zh.is_empty() {
                    result.sentences.push(DictSentenceItem { en, zh, source });
                    matched_yd = true;
                }
            }
        }

        // 4. syno 同义词
        if let Some(synos) = yd.get("syno").and_then(|v| v.get("synos")).and_then(|v| v.as_array()) {
            for s in synos.iter().take(4) {
                if let Some(ws) = s.get("syno").and_then(|v| v.get("ws")).and_then(|v| v.as_array()) {
                    for w in ws.iter().take(4) {
                        if let Some(word) = w.get("w").and_then(|v| v.as_str()) {
                            push_unique(&mut result.synonyms, word.to_string(), 12);
                        }
                    }
                }
            }
        }

        if matched_yd {
            result.sources.push("有道词典".to_string());
        }
    }

    // 5. Free Dictionary API 补充英英释义、IPA 音标与同反义词
    if let Some(fd) = fd_opt {
        if let Some(entries) = fd.as_array() {
            let mut matched_fd = false;
            for entry in entries.iter().take(2) {
                if result.us_phonetic.is_empty() {
                    if let Some(ph) = entry.get("phonetic").and_then(|v| v.as_str()) {
                        result.us_phonetic = ph.trim().trim_matches('/').to_string();
                    }
                }
                if let Some(meanings) = entry.get("meanings").and_then(|v| v.as_array()) {
                    for m in meanings.iter().take(4) {
                        let pos = m
                            .get("partOfSpeech")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .trim()
                            .to_string();
                        let mut defs: Vec<String> = Vec::new();
                        let mut syns: Vec<String> = Vec::new();
                        let mut ants: Vec<String> = Vec::new();

                        if let Some(d_arr) = m.get("definitions").and_then(|v| v.as_array()) {
                            for d in d_arr.iter().take(3) {
                                if let Some(def) = d.get("definition").and_then(|v| v.as_str()) {
                                    defs.push(def.trim().to_string());
                                    matched_fd = true;
                                }
                            }
                        }
                        if let Some(s_arr) = m.get("synonyms").and_then(|v| v.as_array()) {
                            for s in s_arr.iter().take(6) {
                                if let Some(sv) = s.as_str() {
                                    push_unique(&mut syns, sv.to_string(), 6);
                                    push_unique(&mut result.synonyms, sv.to_string(), 12);
                                }
                            }
                        }
                        if let Some(a_arr) = m.get("antonyms").and_then(|v| v.as_array()) {
                            for a in a_arr.iter().take(6) {
                                if let Some(av) = a.as_str() {
                                    push_unique(&mut ants, av.to_string(), 6);
                                    push_unique(&mut result.antonyms, av.to_string(), 12);
                                }
                            }
                        }
                        if !defs.is_empty() {
                            result.en_definitions.push(DictEnglishDef {
                                pos,
                                definitions: defs,
                                synonyms: syns,
                                antonyms: ants,
                            });
                        }
                    }
                }
            }
            if matched_fd {
                result.sources.push("Free Dictionary".to_string());
            }
        }
    }

    if result.zh_definitions.is_empty()
        && result.en_definitions.is_empty()
        && result.phrases.is_empty()
    {
        return Err(format!("在线词典暂未收录「{cleaned}」，可尝试「AI 语境深解」直接解析词组或句子。"));
    }

    Ok(result)
}

#[tauri::command]
pub async fn suggest_dictionary_online(prefix: String) -> Result<Vec<DictSuggestItem>, String> {
    let cleaned = prefix.trim();
    if cleaned.is_empty() {
        return Ok(Vec::new());
    }
    let client = build_dict_client(None, 4)?;
    let enc = percent_encode(cleaned);
    let url = format!(
        "https://dict.youdao.com/suggest?num=8&ver=3.0&doctype=json&cache=false&le=en&q={enc}"
    );
    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("联想查询失败: {e}"))?;
    if !resp.status().is_success() {
        return Ok(Vec::new());
    }
    let val: Value = resp.json().await.map_err(|e| format!("解析联想结果失败: {e}"))?;
    let mut items = Vec::new();
    if let Some(entries) = val
        .get("data")
        .and_then(|v| v.get("entries"))
        .and_then(|v| v.as_array())
    {
        for e in entries.iter().take(8) {
            let entry = e.get("entry").and_then(|v| v.as_str()).unwrap_or("").trim();
            let explain = e.get("explain").and_then(|v| v.as_str()).unwrap_or("").trim();
            if !entry.is_empty() {
                items.push(DictSuggestItem {
                    entry: entry.to_string(),
                    explain: explain.to_string(),
                });
            }
        }
    }
    Ok(items)
}

#[tauri::command]
pub async fn fetch_dict_audio_base64(word: String, accent: String) -> Result<String, String> {
    let cleaned = word.trim();
    if cleaned.is_empty() {
        return Err("缺少朗读词条".to_string());
    }
    let voice_type = if accent.eq_ignore_ascii_case("uk") { "1" } else { "2" };
    let enc = percent_encode(cleaned);
    let url = format!("https://dict.youdao.com/dictvoice?audio={enc}&type={voice_type}");
    let client = build_dict_client(None, 8)?;
    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("获取真人发音音频失败: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("音频接口返回 HTTP {}", resp.status().as_u16()));
    }
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("读取音频数据失败: {e}"))?;
    if bytes.is_empty() {
        return Err("返回音频为空".to_string());
    }
    let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
    Ok(format!("data:audio/mpeg;base64,{b64}"))
}
