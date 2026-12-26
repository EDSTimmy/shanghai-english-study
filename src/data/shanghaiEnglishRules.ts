/**
 * 上海高考英语词典 AI 语境深解规范说明
 */
export const SHANGHAI_DICT_EXPLAIN_NOTES = `
【上海高考英语词典语境深解规范】
1. 熟词僻义优先：重点点破高三一模/二模与高考真题中常见的“熟词僻义”与词性活用。
2. 搭配结构明确：固定词组须注明及物性、介词要求及非谓语搭配（如介词 to + doing）。
3. 易混辨析精准：对比形近词与近义词在语域、主语限制与情感色彩上的差异。
`.trim();

/**
 * 构造面向上海高考英语（高三一模/二模/真题难度）的词典 AI 语境深解提示词
 */
export function buildDictDeepExplainPrompt(query: string, baseMeaning?: string): string {
  return `你是上海高考英语词典与词汇教研专家。请对英文词条或短语「${query}」进行面向上海高考（高三一模/二模/真题难度）的深度语境解析。
${baseMeaning ? `【基础词典释义参考】${baseMeaning}` : ''}

请严格只输出 JSON（JSON 字符串内换行请使用标准 \\n）：
{
  "word": "${query}",
  "phonetic": "推荐音标",
  "core_summary": "一句话精准点破核心意象与记忆抓手",
  "polysemy_traps": [
    {"sense": "熟词僻义/高阶语境义", "hint": "上海高考常考场景与辨识线索", "example_en": "例句", "example_zh": "译文"}
  ],
  "collocations": [
    {"expression": "高频固定词组/搭配", "meaning_zh": "中文义（建议含词性标注，如 v.phr. / adj.phr.）", "usage_pattern": "介词/结构模板", "exam_trap": "易错点", "example_en": "例句", "example_zh": "译文", "topic_tag": "搭配标签"}
  ],
  "confusables": [
    {"term": "形近或近义易混词", "diff": "精准辨析（语域/搭配/主语限制）"}
  ],
  "gaokao_translation_demo": {
    "zh": "一句贴近上海高考难度的中文待译句（含括号提示）",
    "en": "高分地道参考英文译文"
  }
}`;
}
