export function publicationText(p){
 const title='0xAI 每日 AI 新闻｜'+p.date;
 const headlines=p.news.map((n,i)=>(i+1)+'. '+n.headline).join('\n');
 const short=p.news.map((n,i)=>(i+1)+'、'+n.headline+'\n'+n.summary+(n.impact?'\n观察：'+n.impact:'')).join('\n\n');
 const long=p.news.map((n,i)=>'## '+(i+1)+'. '+n.headline+'\n\n'+n.summary+(n.impact?'\n\n行业观察：'+n.impact:'')+'\n\n来源：'+n.source+'\n'+n.url).join('\n\n');
 return '# '+title+'\n\n## 微博（纯文本）\n\n'+title+'\n\n'+short+'\n\n#AI新闻# #人工智能#\n\n## 微信公众号草稿\n\n'+title+'\n\n'+long+'\n\n## B站 / 视频号发布简介\n\n'+title+'\n\n本期关注：\n'+headlines+'\n\n#AI #人工智能 #每日AI新闻\n\n## 原始来源（发布前核对）\n\n'+p.news.map(n=>n.source+'：'+n.url).join('\n')+'\n';
}
