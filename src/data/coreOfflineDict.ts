export interface OfflineDictEntry {
  word: string;
  ukPhonetic?: string;
  usPhonetic?: string;
  examTags: string[];
  zhDefinitions: string[];
  usagePattern?: string;
  examTrap?: string;
  phrases?: Array<{ expression: string; meaningZh: string }>;
  sentences?: Array<{ en: string; zh: string }>;
  synonyms?: string[];
}

/**
 * 上海高考英语高频核心词汇、熟词僻义与必背固定词组离线基础词库（断网毫秒级检索与联想）
 */
export const CORE_OFFLINE_DICT: OfflineDictEntry[] = [
  {
    word: 'account for',
    ukPhonetic: 'əˈkaʊnt fɔː(r)',
    usPhonetic: 'əˈkaʊnt fɔːr',
    examTags: ['上海高考高频', '完形', '中译英'],
    zhDefinitions: ['v.phr. 解释……的原因，说明；占（一定比例或数量）；对……负责'],
    usagePattern: 'account for + n. / percentage / reason',
    examTrap: '上海高考常考“占比例”和“解释原因”两个高阶义项，切勿与 count on（指望）混淆',
    sentences: [
      { en: 'Renewable energy accounts for nearly 35% of the region’s electricity supply.', zh: '可再生能源占该地区电力供应的近 35%。' },
      { en: 'How do you account for the sudden drop in museum attendance?', zh: '你如何解释博物馆参观人数骤降的原因？' },
    ],
    synonyms: ['explain', 'make up', 'contribute to'],
  },
  {
    word: 'be subject to',
    ukPhonetic: 'biː ˈsʌbdʒɪkt tuː',
    usPhonetic: 'biː ˈsʌbdʒekt tuː',
    examTags: ['上海高考高频', '11选10', '阅读'],
    zhDefinitions: ['adj.phr. 易遭受……的；受……支配/约束；取决于（以……为准）'],
    usagePattern: 'be subject to + n. / doing（注意 to 为介词！）',
    examTrap: '这里的 to 是介词，后接名词或动名词；且 subject 读音与“学科”不同，表示“易受影响”',
    sentences: [
      { en: 'Flight schedules are subject to change without prior notice due to extreme weather.', zh: '因极端天气，航班时刻可能会随时变动，恕不另行通知。' },
    ],
    synonyms: ['be vulnerable to', 'be exposed to', 'depend on'],
  },
  {
    word: 'in terms of',
    ukPhonetic: 'ɪn tɜːmz ɒv',
    usPhonetic: 'ɪn tɜːrmz əv',
    examTags: ['上海高考高频', '中译英', '作文'],
    zhDefinitions: ['prep.phr. 就……而言；从……角度来看；在……方面'],
    usagePattern: 'in terms of + n. / doing',
    examTrap: '注意 terms 必须用复数形式，切忌漏写 s',
    sentences: [
      { en: 'In terms of cost-effectiveness, public transit clearly outperforms private cars.', zh: '就性价比而言，公共交通明显优于私家车。' },
    ],
    synonyms: ['regarding', 'with respect to', 'when it comes to'],
  },
  {
    word: 'have access to',
    ukPhonetic: 'hæv ˈækses tuː',
    usPhonetic: 'hæv ˈækses tuː',
    examTags: ['上海高考高频', '语法填空', '中译英'],
    zhDefinitions: ['v.phr. 有机会使用/接触；能够进入/获取'],
    usagePattern: 'have access to + n.（access 不可数，无冠词 a，to 为介词）',
    examTrap: 'access 作不可数名词不加 a/an，且不能与 assess（评估）或 excess（过量）拼混',
    sentences: [
      { en: 'Residents now have free access to digital archives at the community library.', zh: '居民如今可以在社区图书馆免费查阅数字档案。' },
    ],
    synonyms: ['be accessible to', 'gain entry to'],
  },
  {
    word: 'contribute to',
    ukPhonetic: 'kənˈtrɪbjuːt tuː',
    usPhonetic: 'kənˈtrɪbjuːt tuː',
    examTags: ['上海高考高频', '完形', '中译英'],
    zhDefinitions: ['v.phr. 促成，导致（好事或坏事均可）；有助于；向……投稿/捐献'],
    usagePattern: 'contribute to + n. / doing（to 为介词）',
    examTrap: '不仅表示正面“作贡献”，在阅读和翻译中常考中性/负面“导致、造成”',
    sentences: [
      { en: 'Prolonged screen exposure before sleep can contribute to chronic fatigue.', zh: '睡前长时间看屏幕会导致慢性疲劳。' },
    ],
    synonyms: ['lead to', 'result in', 'give rise to'],
  },
  {
    word: 'attribute to',
    ukPhonetic: 'əˈtrɪbjuːt tuː',
    usPhonetic: 'əˈtrɪbjuːt tuː',
    examTags: ['上海高考高频', '阅读', '中译英'],
    zhDefinitions: ['v.phr. 把……归因于；认为是……的结果'],
    usagePattern: 'attribute A(结果) to B(原因) / be attributed to',
    examTrap: '方向极易与 contribute to 颠倒：attribute 结果 to 原因；contribute 原因 to 结果！',
    sentences: [
      { en: 'She attributed her steady progress in English to daily phrase reviewing.', zh: '她将自己英语的稳步进步归功于每日的词组复习。' },
    ],
    synonyms: ['owe...to...', 'ascribe...to...'],
  },
  {
    word: 'make a difference',
    ukPhonetic: 'meɪk ə ˈdɪfrəns',
    usPhonetic: 'meɪk ə ˈdɪfrəns',
    examTags: ['上海高考高频', '中译英', '作文'],
    zhDefinitions: ['v.phr. 有影响，起重要作用；带来改变'],
    usagePattern: 'make a (big/huge) difference to sb./sth.',
    examTrap: '后接影响对象时用介词 to，不可漏掉不定冠词 a',
    sentences: [
      { en: 'Even small everyday habits can make a lasting difference to our mental health.', zh: '即使是微小的日常习惯也能对心理健康产生持久影响。' },
    ],
    synonyms: ['matter', 'count', 'have an impact on'],
  },
  {
    word: 'take into account',
    ukPhonetic: 'teɪk ˈɪntuː əˈkaʊnt',
    usPhonetic: 'teɪk ˈɪntuː əˈkaʊnt',
    examTags: ['上海高考高频', '中译英', '完形'],
    zhDefinitions: ['v.phr. 把……考虑在内，顾及'],
    usagePattern: 'take sth. into account / take into account + 长宾语/that从句',
    examTrap: '宾语较长时常后置为 take into account sth.；同义结构 take...into consideration',
    sentences: [
      { en: 'Urban planners must take residents’ commuting needs into account.', zh: '城市规划者必须将居民的通勤需求考虑在内。' },
    ],
    synonyms: ['take into consideration', 'factor in', 'allow for'],
  },
  {
    word: 'in contrast to',
    ukPhonetic: 'ɪn ˈkɒntrɑːst tuː',
    usPhonetic: 'ɪn ˈkɑːntræst tuː',
    examTags: ['上海高考高频', '六选四', '完形'],
    zhDefinitions: ['prep.phr. 与……形成鲜明对比；与……截然不同'],
    usagePattern: 'in contrast to / with + n.',
    examTrap: '注意与 by contrast（副词短语，后直接加逗号不接宾语）的句法区别',
    sentences: [
      { en: 'In contrast to his calm exterior, he was deeply anxious about the audition.', zh: '与他平静的外表相反，他对试镜内心十分焦虑。' },
    ],
    synonyms: ['unlike', 'as opposed to', 'in sharp contrast with'],
  },
  {
    word: 'regardless of',
    ukPhonetic: 'rɪˈɡɑːdləs ɒv',
    usPhonetic: 'rɪˈɡɑːrdləs əv',
    examTags: ['上海高考高频', '语法填空', '中译英'],
    zhDefinitions: ['prep.phr. 不管，不顾，无论'],
    usagePattern: 'regardless of + n. / doing / wh-从句',
    examTrap: '是介词短语，不能直接接完整陈述句（不能写 regardless of it rained）',
    sentences: [
      { en: 'The volunteers carried on with the cleanup regardless of the pouring rain.', zh: '不管倾盆大雨，志愿者们仍继续清理工作。' },
    ],
    synonyms: ['despite', 'in spite of', 'irrespective of'],
  },
  {
    word: 'on account of',
    ukPhonetic: 'ɒn əˈkaʊnt ɒv',
    usPhonetic: 'ɑːn əˈkaʊnt əv',
    examTags: ['上海高考高频', '完形', '阅读'],
    zhDefinitions: ['prep.phr. 因为，由于'],
    usagePattern: 'on account of + n. / doing',
    examTrap: '极易与 on no account（绝不，放句首要部分倒装！）混淆',
    sentences: [
      { en: 'The outdoor concert was postponed on account of the sudden thunderstorm.', zh: '由于突如其来的雷阵雨，露天音乐会被推迟了。' },
    ],
    synonyms: ['due to', 'owing to', 'because of'],
  },
  {
    word: 'on no account',
    ukPhonetic: 'ɒn nəʊ əˈkaʊnt',
    usPhonetic: 'ɑːn noʊ əˈkaʊnt',
    examTags: ['上海高考高频', '倒装', '中译英'],
    zhDefinitions: ['adv.phr. 绝不，在任何情况下都不'],
    usagePattern: 'On no account + 助动词/情态动词 + 主语 + 动词原形（部分倒装！）',
    examTrap: '位于句首必须引起主句部分倒装，同义短语 by no means / under no circumstances',
    sentences: [
      { en: 'On no account should we sacrifice long-term ecological balance for short-term profit.', zh: '我们绝不应为了短期利益而牺牲长期生态平衡。' },
    ],
    synonyms: ['by no means', 'under no circumstances', 'in no way'],
  },
  {
    word: 'turn out',
    ukPhonetic: 'tɜːn aʊt',
    usPhonetic: 'tɜːrn aʊt',
    examTags: ['上海高考高频', '语法填空', '中译英'],
    zhDefinitions: ['v.phr. 结果是，证明是（无被动！）；生产；出席，到场'],
    usagePattern: 'turn out (to be) + adj./n. / It turns out that...',
    examTrap: '作系动词“结果证明是”时绝对不能用被动语态（绝不写 was turned out）',
    sentences: [
      { en: 'What seemed like a setback at first turned out to be a turning point in his career.', zh: '起初看似挫折的事，结果成了他职业生涯的转折点。' },
    ],
    synonyms: ['prove to be', 'end up'],
  },
  {
    word: 'give way to',
    ukPhonetic: 'ɡɪv weɪ tuː',
    usPhonetic: 'ɡɪv weɪ tuː',
    examTags: ['上海高考高频', '完形', '阅读'],
    zhDefinitions: ['v.phr. 给……让路；被……取代；向……屈服'],
    usagePattern: 'give way to + n.',
    examTrap: '常在阅读中表时代变迁“旧事物被新事物取代”，注意与 give rise to（引起）区分',
    sentences: [
      { en: 'Traditional paper tickets have gradually given way to QR codes across the metro network.', zh: '传统纸质车票已在地铁网络中逐渐被二维码取代。' },
    ],
    synonyms: ['be replaced by', 'yield to', 'make room for'],
  },
  {
    word: 'give rise to',
    ukPhonetic: 'ɡɪv raɪz tuː',
    usPhonetic: 'ɡɪv raɪz tuː',
    examTags: ['上海高考高频', '阅读', '中译英'],
    zhDefinitions: ['v.phr. 引起，导致，引发（通常接抽象名词如担忧/争议/变化）'],
    usagePattern: 'give rise to + n.',
    examTrap: 'rise 前无冠词，不要误写成 give a rise to',
    sentences: [
      { en: 'Rapid advances in generative AI have given rise to heated debates over copyright.', zh: '生成式人工智能的迅猛发展引发了关于版权的激烈争论。' },
    ],
    synonyms: ['lead to', 'trigger', 'bring about', 'result in'],
  },
  {
    word: 'be committed to',
    ukPhonetic: 'biː kəˈmɪtɪd tuː',
    usPhonetic: 'biː kəˈmɪtɪd tuː',
    examTags: ['上海高考高频', '语法填空', '作文'],
    zhDefinitions: ['adj.phr. 致力于，全身心投入于；承诺做……'],
    usagePattern: 'be committed to + n. / doing（to 为介词！）',
    examTrap: 'to 后必须用动名词 doing，切忌受不定式影响误填动词原形',
    sentences: [
      { en: 'The research team is committed to developing low-carbon building materials.', zh: '该研究团队致力于研发低碳建筑材料。' },
    ],
    synonyms: ['be dedicated to', 'be devoted to'],
  },
  {
    word: 'be bound to',
    ukPhonetic: 'biː baʊnd tuː',
    usPhonetic: 'biː baʊnd tuː',
    examTags: ['上海高考高频', '中译英', '阅读'],
    zhDefinitions: ['adj.phr. 必然会，一定会；受约束；开往……的（be bound for）'],
    usagePattern: 'be bound to + do',
    examTrap: '区分 be bound to do（必然会）与 be bound for + 地点（驶往某地）',
    sentences: [
      { en: 'Consistent effort combined with effective methods is bound to pay off.', zh: '持之以恒的努力加上科学的方法必然会有回报。' },
    ],
    synonyms: ['be certain to', 'be sure to', 'inevitably'],
  },
  {
    word: 'pay off',
    ukPhonetic: 'peɪ ɒf',
    usPhonetic: 'peɪ ɔːf',
    examTags: ['上海高考高频', '完形', '中译英'],
    zhDefinitions: ['v.phr. 取得成功，得到回报（不及物，无被动）；还清（债务，及物）'],
    usagePattern: 'efforts pay off（无被动）/ pay off debts',
    examTrap: '表示“努力得到回报”时用主动语态，绝不能写 efforts were paid off',
    sentences: [
      { en: 'Months of intensive rehearsal finally paid off on the opening night.', zh: '数月的高强度排练终于在首演之夜获得了回报。' },
    ],
    synonyms: ['bear fruit', 'yield rewards'],
  },
  {
    word: 'set aside',
    ukPhonetic: 'set əˈsaɪd',
    usPhonetic: 'set əˈsaɪd',
    examTags: ['上海高考高频', '完形', '中译英'],
    zhDefinitions: ['v.phr. 留出，拨出（时间/金钱）；把……放一边，暂不考虑'],
    usagePattern: 'set aside + time/money/differences',
    examTrap: '辨析 set out（出发/着手）、set off（动身/引爆/引发）、set up（建立）',
    sentences: [
      { en: 'Try to set aside fifteen minutes every evening to review your mistake notebook.', zh: '尽量每晚留出十五分钟复习你的错题本。' },
    ],
    synonyms: ['put aside', 'reserve', 'allocate'],
  },
  {
    word: 'bring about',
    ukPhonetic: 'brɪŋ əˈbaʊt',
    usPhonetic: 'brɪŋ əˈbaʊt',
    examTags: ['上海高考高频', '完形', '阅读'],
    zhDefinitions: ['v.phr. 导致，引起，带来（变革/结果）'],
    usagePattern: 'bring about + changes / reforms / improvements',
    examTrap: '区分 bring up（抚养/提出）、bring in（引入/赚取）、bring out（出版/激发出）',
    sentences: [
      { en: 'The newly launched subway line has brought about tremendous convenience for commuters.', zh: '新开通的地铁线路为通勤者带来了极大便利。' },
    ],
    synonyms: ['cause', 'lead to', 'give rise to'],
  },
  {
    word: 'come across',
    ukPhonetic: 'kʌm əˈkrɒs',
    usPhonetic: 'kʌm əˈkrɔːs',
    examTags: ['上海高考高频', '完形', '阅读'],
    zhDefinitions: ['v.phr. 偶然遇到，无意发现；给人以……印象（熟词僻义！）'],
    usagePattern: 'come across sb./sth. / come across as + adj./n.',
    examTrap: '熟词僻义：come across as confident 意为“给人的印象很自信”',
    sentences: [
      { en: 'Although shy in private, she comes across as remarkably poised on stage.', zh: '尽管私下害羞，但她在舞台上给人以格外镇定自若的印象。' },
    ],
    synonyms: ['run into', 'encounter', 'strike sb. as'],
  },
  {
    word: 'live up to',
    ukPhonetic: 'lɪv ʌp tuː',
    usPhonetic: 'lɪv ʌp tuː',
    examTags: ['上海高考高频', '完形', '中译英'],
    zhDefinitions: ['v.phr. 不辜负（期望），达到（标准/名声）'],
    usagePattern: 'live up to one’s expectations / reputation / standards',
    examTrap: '切忌与 put up with（忍受）、keep up with（跟上）、make up for（弥补）混淆',
    sentences: [
      { en: 'The documentary truly lived up to the high expectations of its audience.', zh: '这部纪录片确实不负观众的高期待。' },
    ],
    synonyms: ['meet expectations', 'fulfill'],
  },
  {
    word: 'make up for',
    ukPhonetic: 'meɪk ʌp fɔː(r)',
    usPhonetic: 'meɪk ʌp fɔːr',
    examTags: ['上海高考高频', '完形', '中译英'],
    zhDefinitions: ['v.phr. 弥补，补偿（损失/不足/耽误的时间）'],
    usagePattern: 'make up for + lost time / lack of experience',
    examTrap: '不要漏掉介词 for；make up 单独可表“编造、组成、和解、化妆”',
    sentences: [
      { en: 'His enthusiasm and quick learning more than made up for his lack of experience.', zh: '他的热情和快速学习能力充分弥补了他经验的不足。' },
    ],
    synonyms: ['compensate for', 'offset'],
  },
  {
    word: 'put up with',
    ukPhonetic: 'pʊt ʌp wɪð',
    usPhonetic: 'pʊt ʌp wɪð',
    examTags: ['上海高考高频', '完形', '阅读'],
    zhDefinitions: ['v.phr. 忍受，容忍'],
    usagePattern: 'put up with + n. / doing',
    examTrap: '同义高频正式词 tolerate / endure，注意三个词完整搭配',
    sentences: [
      { en: 'Residents refused to put up with the constant noise from the construction site.', zh: '居民们拒绝再忍受工地持续不断的噪音。' },
    ],
    synonyms: ['tolerate', 'bear', 'stand'],
  },
  {
    word: 'in favor of',
    ukPhonetic: 'ɪn ˈfeɪvə(r) ɒv',
    usPhonetic: 'ɪn ˈfeɪvər əv',
    examTags: ['上海高考高频', '阅读', '作文'],
    zhDefinitions: ['prep.phr. 支持，赞成；有利于；为了换取/改用'],
    usagePattern: 'be in favor of + n./doing / abandon A in favor of B',
    examTrap: '熟词僻义：abandon A in favor of B 意为“放弃 A 而选用 B”',
    sentences: [
      { en: 'More young travelers are abandoning packed itineraries in favor of slow city walks.', zh: '越来越多年轻游客放弃紧凑行程，转而选择慢节奏城市漫步。' },
    ],
    synonyms: ['support', 'be for', 'opt for'],
  },
  {
    word: 'in the long run',
    ukPhonetic: 'ɪn ðə lɒŋ rʌn',
    usPhonetic: 'ɪn ðə lɔːŋ rʌn',
    examTags: ['上海高考高频', '作文', '中译英'],
    zhDefinitions: ['adv.phr. 从长远来看，最终'],
    usagePattern: 'In the long run, ...',
    examTrap: '写作议论文黄金衔接词，对应反义 in the short term',
    sentences: [
      { en: 'Investing in preventive healthcare saves huge medical costs in the long run.', zh: '投资于预防性医疗从长远来看能节省巨额医疗开支。' },
    ],
    synonyms: ['eventually', 'in the long term'],
  },
  {
    word: 'have an edge over',
    ukPhonetic: 'hæv ən edʒ ˈəʊvə(r)',
    usPhonetic: 'hæv ən edʒ ˈoʊvər',
    examTags: ['上海高考高频', '阅读', '中译英'],
    zhDefinitions: ['v.phr. 比……更有优势，略胜一筹'],
    usagePattern: 'have/gain an edge over sb./sth.',
    examTrap: 'edge 熟词僻义表“优势”，搭配介词 over',
    sentences: [
      { en: 'Bilingual graduates often have a competitive edge over others in international trade.', zh: '双语毕业生在国际贸易中往往比其他人更有竞争优势。' },
    ],
    synonyms: ['have an advantage over', 'outperform'],
  },
  {
    word: 'address',
    ukPhonetic: 'əˈdres',
    usPhonetic: 'əˈdres',
    examTags: ['上海高考熟词僻义', '11选10', '阅读'],
    zhDefinitions: ['v. 设法解决，处理（问题）；向……发表演说；称呼', 'n. 地址；演讲'],
    usagePattern: 'address a problem / challenge / concern; address the audience',
    examTrap: '上海高考高频熟词僻义！作动词绝大多数时候考“解决/应对（问题）”而非“写地址”',
    phrases: [
      { expression: 'address the issue', meaningZh: '解决这一问题' },
      { expression: 'address the root cause', meaningZh: '从根源上解决' },
    ],
    sentences: [
      { en: 'Urgent measures are needed to address the widening digital divide among seniors.', zh: '亟需采取紧急措施解决老年人日益扩大的数字鸿沟。' },
    ],
    synonyms: ['tackle', 'handle', 'deal with'],
  },
  {
    word: 'feature',
    ukPhonetic: 'ˈfiːtʃə(r)',
    usPhonetic: 'ˈfiːtʃər',
    examTags: ['上海高考熟词僻义', '11选10', '阅读'],
    zhDefinitions: ['v. 以……为特色；由……主演；在……中占重要地位', 'n. 特征，特点；专题报道'],
    usagePattern: 'sth. features + 特色内容 / be featured in',
    examTrap: '11选10 高频动词用法：作及物动词表“以……为特色，包含”',
    sentences: [
      { en: 'The exhibition features over 200 rare artifacts unearthed along the Silk Road.', zh: '该展览以 200 余件丝绸之路沿线出土的珍贵文物为特色。' },
    ],
    synonyms: ['highlight', 'showcase', 'highlight'],
  },
  {
    word: 'credit',
    ukPhonetic: 'ˈkredɪt',
    usPhonetic: 'ˈkredɪt',
    examTags: ['上海高考熟词僻义', '阅读', '11选10'],
    zhDefinitions: ['n. 赞扬，功劳；学分；信用，赊账', 'v. 把……归功于；相信'],
    usagePattern: 'give credit to sb. / credit A with B / to one’s credit（值得赞扬的是）',
    examTrap: '熟词僻义常考“功劳、赞誉”及固定短语 to one’s credit（值得称赞的是）',
    phrases: [
      { expression: 'to one’s credit', meaningZh: '值得赞扬的是' },
      { expression: 'credit A with B', meaningZh: '把 B 归功于 A' },
    ],
    sentences: [
      { en: 'To his credit, he admitted the oversight immediately and proposed a fix.', zh: '值得赞扬的是，他立刻承认了疏漏并提出了修复方案。' },
    ],
    synonyms: ['praise', 'recognition', 'attribute'],
  },
  {
    word: 'deliver',
    ukPhonetic: 'dɪˈlɪvə(r)',
    usPhonetic: 'dɪˈlɪvər',
    examTags: ['上海高考熟词僻义', '完形', '阅读'],
    zhDefinitions: ['v. 兑现（承诺），达成预期效果；发表（演讲）；递送；接生'],
    usagePattern: 'deliver on a promise / deliver a speech / deliver results',
    examTrap: '阅读中极常考 deliver on one’s promise（兑现承诺）或 deliver results（拿出成果）',
    phrases: [
      { expression: 'deliver on a promise', meaningZh: '兑现承诺' },
      { expression: 'deliver a speech', meaningZh: '发表演讲' },
    ],
    sentences: [
      { en: 'Only time will tell whether the new policy can deliver on its ambitious goals.', zh: '唯有时间能证明这项新政策能否兑现其宏伟目标。' },
    ],
    synonyms: ['fulfill', 'carry out', 'achieve'],
  },
  {
    word: 'engage',
    ukPhonetic: 'ɪnˈɡeɪdʒ',
    usPhonetic: 'ɪnˈɡeɪdʒ',
    examTags: ['上海高考高频', '11选10', '语法填空'],
    zhDefinitions: ['v. 吸引住（注意力/兴趣）；参与，从事；雇佣；订婚'],
    usagePattern: 'engage in + 活动 / be engaged in / engage students’ interest',
    examTrap: '注意主动 engage in 与被动 be engaged in 均表示“参与、忙于”',
    phrases: [
      { expression: 'engage in', meaningZh: '参与，从事' },
      { expression: 'be engaged in', meaningZh: '忙于，致力于' },
    ],
    sentences: [
      { en: 'Interactive experiments effectively engage students in scientific inquiry.', zh: '互动实验能有效吸引学生参与科学探究。' },
    ],
    synonyms: ['participate in', 'involve', 'captivate'],
  },
  {
    word: 'resilient',
    ukPhonetic: 'rɪˈzɪliənt',
    usPhonetic: 'rɪˈzɪljənt',
    examTags: ['上海高考高频', '阅读', '作文'],
    zhDefinitions: ['adj. 有韧性的，能迅速从挫折中恢复的；有弹性的'],
    usagePattern: 'be resilient to + adversity/shocks',
    examTrap: '高三一模/二模与阅读高频褒义词，名词形式 resilience',
    sentences: [
      { en: 'Children who learn from failure tend to grow into more resilient adults.', zh: '学会从失败中吸取教训的孩子往往会成长为更有韧性的成年人。' },
    ],
    synonyms: ['tough', 'adaptable', 'buoyant'],
  },
  {
    word: 'sustainable',
    ukPhonetic: 'səˈsteɪnəbl',
    usPhonetic: 'səˈsteɪnəbl',
    examTags: ['上海高考高频', '阅读', '作文'],
    zhDefinitions: ['adj. 可持续的，环保的；能够长期维持的'],
    usagePattern: 'sustainable development / lifestyle / growth',
    examTrap: '动词 sustain（维持/遭受），名词 sustainability',
    sentences: [
      { en: 'Building a sustainable city requires joint efforts from both residents and policymakers.', zh: '建设可持续发展城市需要居民和决策者的共同努力。' },
    ],
    synonyms: ['viable', 'eco-friendly', 'maintainable'],
  },
  {
    word: 'nevertheless',
    ukPhonetic: 'ˌnevəðəˈles',
    usPhonetic: 'ˌnevərðəˈles',
    examTags: ['上海高考高频', '六选四', '完形'],
    zhDefinitions: ['adv. 尽管如此，不过，然而'],
    usagePattern: '副词，常放句首或句中用逗号隔开，不能当连词直接连两个主句！',
    examTrap: '语法填空易错：nevertheless/however 是副词而非连词，两句间必须有句号或分号',
    sentences: [
      { en: 'The task was daunting; nevertheless, the students completed it ahead of schedule.', zh: '任务十分艰巨；尽管如此，同学们还是提前完成了。' },
    ],
    synonyms: ['nonetheless', 'however', 'yet'],
  },
  {
    word: 'compromise',
    ukPhonetic: 'ˈkɒmprəmaɪz',
    usPhonetic: 'ˈkɑːmprəmaɪz',
    examTags: ['上海高考熟词僻义', '阅读', '11选10'],
    zhDefinitions: ['v. 妥协，折中；损害，危及（熟词僻义！）', 'n. 妥协，折中方案'],
    usagePattern: 'reach a compromise / compromise on sth. / compromise safety/privacy（损害安全/隐私）',
    examTrap: '上海阅读极高频熟词僻义：compromise + 抽象好名词 = “损害/危及”！',
    phrases: [
      { expression: 'reach a compromise', meaningZh: '达成妥协' },
      { expression: 'compromise on quality', meaningZh: '在质量上妥协' },
    ],
    sentences: [
      { en: 'Cutting costs should never compromise the safety of passengers.', zh: '削减成本绝不应危及乘客的安全。' },
    ],
    synonyms: ['undermine', 'jeopardize', 'make concessions'],
  },
  {
    word: 'appeal to',
    ukPhonetic: 'əˈpiːl tuː',
    usPhonetic: 'əˈpiːl tuː',
    examTags: ['上海高考高频', '完形', '中译英'],
    zhDefinitions: ['v.phr. 吸引，对……有吸引力；呼吁，恳求；诉诸'],
    usagePattern: 'sth. appeals to sb.（无被动！）/ appeal to sb. to do sth.',
    examTrap: '表示“吸引某人”时主语通常是物，无被动；形容词 appealing（有吸引力的）',
    sentences: [
      { en: 'The museum’s immersive night tours strongly appeal to young visitors.', zh: '博物馆的沉浸式夜游对年轻游客极具吸引力。' },
    ],
    synonyms: ['attract', 'draw', 'call on'],
  },
  {
    word: 'result in',
    ukPhonetic: 'rɪˈzʌlt ɪn',
    usPhonetic: 'rɪˈzʌlt ɪn',
    examTags: ['上海高考高频', '完形', '中译英'],
    zhDefinitions: ['v.phr. 导致，造成（后接结果）'],
    usagePattern: '原因 + result in + 结果（对比：结果 + result from + 原因）',
    examTrap: '千万不要把 result in（导致）和 result from（起因于）用反！',
    sentences: [
      { en: 'Ignoring early warning signs often results in far costlier repairs later.', zh: '忽视早期警示信号往往会导致日后代价高昂得多的维修。' },
    ],
    synonyms: ['lead to', 'bring about', 'cause'],
  },
  {
    word: 'in no time',
    ukPhonetic: 'ɪn nəʊ taɪm',
    usPhonetic: 'ɪn noʊ taɪm',
    examTags: ['上海高考高频', '完形', '中译英'],
    zhDefinitions: ['adv.phr. 立刻，很快，转眼之间'],
    usagePattern: '位于句尾表“很快”，不引起倒装（对比 at no time 放句首倒装！）',
    examTrap: '易混辨析：in no time = 很快；at no time = 绝不（置句首部分倒装）',
    sentences: [
      { en: 'With the new online system, students can locate their weak phrases in no time.', zh: '借助新的在线系统，学生能很快定位自己的薄弱词组。' },
    ],
    synonyms: ['in an instant', 'immediately', 'very soon'],
  },
  {
    word: 'be aware of',
    ukPhonetic: 'biː əˈweə(r) ɒv',
    usPhonetic: 'biː əˈwer əv',
    examTags: ['上海高考高频', '语法填空', '作文'],
    zhDefinitions: ['adj.phr. 意识到，察觉到，了解'],
    usagePattern: 'be aware of + n./doing | be aware that + 从句 | raise awareness of',
    examTrap: '后面直接接 that 从句时不能保留 of！',
    sentences: [
      { en: 'Consumers are increasingly aware of the environmental footprint of fast fashion.', zh: '消费者日益意识到快时尚带来的环境足迹。' },
    ],
    synonyms: ['be conscious of', 'realize'],
  },
  {
    word: 'adapt to',
    ukPhonetic: 'əˈdæpt tuː',
    usPhonetic: 'əˈdæpt tuː',
    examTags: ['上海高考高频', '易混辨析', '语法填空'],
    zhDefinitions: ['v.phr. 适应（新环境）；改编（be adapted from）'],
    usagePattern: 'adapt (oneself) to + n./doing | be adapted from（改编自）',
    examTrap: '高频形近词辨析：adapt（适应/改编）vs adopt（采纳/收养）！',
    sentences: [
      { en: 'Freshmen need time to adapt to the self-directed pace of university study.', zh: '新生需要时间适应大学自主学习的节奏。' },
    ],
    synonyms: ['adjust to', 'get accustomed to'],
  },
  {
    word: 'adopt',
    ukPhonetic: 'əˈdɒpt',
    usPhonetic: 'əˈdɑːpt',
    examTags: ['上海高考高频', '易混辨析', '11选10'],
    zhDefinitions: ['v. 采用，采纳（方法/态度/政策）；收养'],
    usagePattern: 'adopt an approach / attitude / policy',
    examTrap: '切忌与 adapt（适应/改编）混淆：a-d-O-pt 的 O 像“抱（收养/采纳）”',
    sentences: [
      { en: 'Many schools have adopted project-based learning to foster critical thinking.', zh: '许多学校已采用项目式学习以培养批判性思维。' },
    ],
    synonyms: ['embrace', 'take up', 'implement'],
  },
  {
    word: 'it occurs to sb. that',
    ukPhonetic: 'ɪt əˈkɜːz tuː',
    usPhonetic: 'ɪt əˈkɜːrz tuː',
    examTags: ['上海高考高频', '中译英', '句型'],
    zhDefinitions: ['pattern 某人突然想到……'],
    usagePattern: 'It occurs/occurred to sb. that... / It never occurred to sb. to do sth.',
    examTrap: 'occur 过去式和过去分词双写 r（occurred），且无被动语态！',
    sentences: [
      { en: 'It suddenly occurred to me that I had left my admission ticket on the desk.', zh: '我突然想到我把准考证落在书桌上了。' },
    ],
    synonyms: ['it strikes sb. that', 'it hits sb. that'],
  },
  {
    word: 'be likely to',
    ukPhonetic: 'biː ˈlaɪkli tuː',
    usPhonetic: 'biː ˈlaɪkli tuː',
    examTags: ['上海高考高频', '中译英', '阅读'],
    zhDefinitions: ['adj.phr. 很可能做……'],
    usagePattern: 'sb./sth. be likely to do | It is likely that...',
    examTrap: '不能用人作主语说 He is probable/possible to do，但可以说 He is likely to do！',
    sentences: [
      { en: 'Students who actively recall phrases are far more likely to retain them long-term.', zh: '主动提取回忆词组的学生更有可能长期记住它们。' },
    ],
    synonyms: ['tend to', 'be prone to'],
  },
  {
    word: 'stand out',
    ukPhonetic: 'stænd aʊt',
    usPhonetic: 'stænd aʊt',
    examTags: ['上海高考高频', '完形', '作文'],
    zhDefinitions: ['v.phr. 脱颖而出，显眼，引人注目'],
    usagePattern: 'stand out from the crowd / stand out as...',
    examTrap: '区分 stand for（代表）、stand by（袖手旁观/支持）',
    sentences: [
      { en: 'Her essay stood out for its vivid examples and tightly structured argument.', zh: '她的文章以生动的例证和严谨的论证结构脱颖而出。' },
    ],
    synonyms: ['excel', 'be conspicuous', 'shine'],
  },
  {
    word: 'break down',
    ukPhonetic: 'breɪk daʊn',
    usPhonetic: 'breɪk daʊn',
    examTags: ['上海高考高频', '完形', '阅读'],
    zhDefinitions: ['v.phr. 出故障，抛锚；分解（化学/任务）；（谈判/情绪）崩溃，破裂'],
    usagePattern: 'break down complex tasks / machines break down / break down barriers',
    examTrap: '多义高频动词短语，阅读中常考“分解（塑料/难题）”或“打破（壁垒）”',
    sentences: [
      { en: 'Breaking down a complex reading sentence into clauses makes its logic crystal clear.', zh: '把复杂的阅读长难句拆解为从句会让逻辑一目了然。' },
    ],
    synonyms: ['decompose', 'collapse', 'dismantle'],
  },
  {
    word: 'carry out',
    ukPhonetic: 'ˈkæri aʊt',
    usPhonetic: 'ˈkæri aʊt',
    examTags: ['上海高考高频', '完形', '阅读'],
    zhDefinitions: ['v.phr. 执行，实施，开展（实验/调查/计划）'],
    usagePattern: 'carry out a survey / experiment / reform',
    examTrap: '区分 carry on（继续）、carry through（坚持完成）',
    sentences: [
      { en: 'The lab carried out a three-year longitudinal study on adolescent sleep patterns.', zh: '该实验室对青少年睡眠模式开展了一项为期三年的追踪研究。' },
    ],
    synonyms: ['conduct', 'implement', 'execute'],
  },
  {
    word: 'keep track of',
    ukPhonetic: 'kiːp træk ɒv',
    usPhonetic: 'kiːp træk əv',
    examTags: ['上海高考高频', '阅读', '中译英'],
    zhDefinitions: ['v.phr. 随时掌握……的动态，记录，追踪'],
    usagePattern: 'keep track of + progress / expenses（反义：lose track of）',
    examTrap: 'track 单数无冠词，反义搭配 lose track of（失去联系/忘记时间）同样高频',
    sentences: [
      { en: 'Smart review logs help learners keep track of their recurring error causes.', zh: '智能复习日志帮助学习者随时追踪自己反复出现的错因。' },
    ],
    synonyms: ['monitor', 'follow', 'record'],
  },
];

export function searchOfflineDictExact(query: string): OfflineDictEntry | null {
  const norm = query.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!norm) return null;
  return CORE_OFFLINE_DICT.find((e) => e.word.toLowerCase() === norm) ?? null;
}

export function suggestOfflineDict(query: string, limit = 8): Array<{ entry: string; explain: string }> {
  const norm = query.trim().toLowerCase();
  if (!norm) return [];
  const scored: Array<{ item: OfflineDictEntry; score: number }> = [];
  for (const item of CORE_OFFLINE_DICT) {
    const low = item.word.toLowerCase();
    const zh = item.zhDefinitions.join('；');
    if (low === norm) {
      scored.push({ item, score: 100 });
    } else if (low.startsWith(norm)) {
      scored.push({ item, score: 80 });
    } else if (low.includes(norm)) {
      scored.push({ item, score: 50 });
    } else if (zh.includes(query.trim())) {
      scored.push({ item, score: 40 });
    }
  }
  return scored
    .sort((a, b) => b.score - a.score || a.item.word.length - b.item.word.length)
    .slice(0, limit)
    .map(({ item }) => ({
      entry: item.word,
      explain: item.zhDefinitions[0] ?? '',
    }));
}
