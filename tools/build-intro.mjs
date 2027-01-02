import {readFileSync,writeFileSync} from 'node:fs';
const logo = name => readFileSync(new URL('../public/assets/echo/logo/1017-echo-unified-'+name+'.svg', import.meta.url),'utf8');
const zh = logo('zh');
const art = new URL('../src/echo-art.js', import.meta.url);
let source = readFileSync(art,'utf8');
for (const name of ['zh','en']) {
  const paths = logo(name).match(/<path d="[^"]*" fill="url[\s\S]*?(?=<\/svg>)/)[0];
  const start = source.indexOf('export const BRAND_'+name.toUpperCase()+'_SVG');
  const offset = source.indexOf('<path d="', source.indexOf('/>', source.indexOf('<path ',start)));
  source = source.slice(0,offset) + paths.replaceAll('#word-gradient-', '#echo-'+name+'-word-gradient-') + source.slice(source.indexOf('</svg>',offset));
}
writeFileSync(art,source);
const params = { u:32, rise:4, h:18, pole:64, weight:6, seconds:2.8, home:true };
// 拾柒遗声。局部原点取自原始画布的 (64, 64)。
// 左半段依次经过中心 O、旗尖 A、转角 C、端点 P。右半段为 Rπ(v) = -v。
// 关键帧使用真实弧长，使两次转折和角度变化对齐，修改参数后也同步。
function generateEcho({u=32,rise=4,h=18,pole=64,weight=6,seconds=4,home=false}={}){
  const a=1.5*u,b=u*.5,dy=1.5*rise,cy=rise/2+h;
  const vertices=[[0,0],[-a,dy],[-b,cy],[-b,cy-pole]];
  const path=sign=>vertices.map(([x,y],i)=>(i?'L':'M')+sign*x+' '+sign*y).join('');
  const theta=Math.atan2(rise,u)*180/Math.PI;
  const edge=Math.hypot(u,h-rise),length=Math.hypot(a,dy)+edge+pole;
  const round=v=>+v.toFixed(5);
  const s=Math.min(1.98,98/a,96/Math.max(cy,pole-cy));
  const word = [...zh.matchAll(/<path d="([^"]+)" fill="url/g)].map(m => '<path d="'+m[1]+'"/>');
  const duration=seconds+'s';
  const end=home?'100%':'78%';
  const typeset=word.map((_,i)=>{
    const from=42+1.25*i;
    return `.g${i}{animation-name:g${i}}
    @keyframes g${i}{
      0%,${from}%{opacity:0;transform:translateX(${i===0?22:6-i*2}px)}
      ${from+10}%,${end}{opacity:1;transform:translateX(0)}
      ${home?'':'87%,100%{opacity:0;transform:translateX(14px)}'}
    }`;
  }).join('\n');
  const build=`
  @keyframes trace{
    0%,3%{stroke-dashoffset:${round(length)};animation-timing-function:cubic-bezier(.48,0,.27,1)}
    14%{stroke-dashoffset:${round(edge+pole)};animation-timing-function:cubic-bezier(.42,.04,.3,.98)}
    21%{stroke-dashoffset:${pole};animation-timing-function:cubic-bezier(.32,.02,.18,1)}
    33%,${home?"100%":"87%"}{stroke-dashoffset:0}
    ${home?"":"100%{stroke-dashoffset:"+round(length)+"}"}
  }
  @keyframes inclination{
    0%,10%{transform:rotate(${round(theta)}deg)}
    23%,100%{transform:rotate(0deg)}
  }
  @keyframes resolve{
    0%{transform:scale(${s*.48});opacity:0}
    3%{transform:scale(${s});opacity:1}
    35%{transform:scale(${s})}
    55%,${end}{transform:translateX(-204.58px) scale(1);opacity:1}
    ${home?'':'90%{transform:scale(1.35);opacity:1} 98%{opacity:1} 100%{transform:scale(1.35);opacity:0}'}
  }
  @keyframes name{
    0%,35%{transform:translateX(204.58px)}
    55%,${end}{transform:translateX(0)}
    ${home?'':'90%,100%{transform:translateX(204.58px)}'}
  }
  ${typeset}`;
  const ink=`<stop stop-color="#329fc4"/><stop offset="1" stop-color="#87ceeb"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" role="img" aria-labelledby="title desc">
<title id="title">拾柒遗声</title>
<desc id="desc">从中心向两端画出水蓝色标志，依次折出旗尖和竖线，最后展开中文站名。</desc>
<!-- u=${u}, rise=${rise}, h=${h}, pole=${pole}, weight=${weight}, t=${seconds}s -->
<style>
  :root{--cycle:${duration}}
  .pen,.tilt,.signature,.type,.type path{
    animation-duration:var(--cycle);animation-fill-mode:both;
    animation-iteration-count:${home?'1':'infinite'};
    animation-timing-function:cubic-bezier(.65,0,.18,1)
  }
  .signature{animation-name:resolve}
  .tilt{animation-name:inclination}
  .pen{animation-name:trace;stroke-dasharray:${round(length+.01)} ${round(length+1)}}

  .type{animation-name:name} .type path{animation-timing-function:cubic-bezier(.24,.03,.25,1)}
  ${home?build.replace('33%,87%','33%,87%,100%').replace(/    100%\{stroke-dashoffset:[^\n]+/,'').replace(/    90%\{transform:scale[^]*?    100%\{transform:scale\(1\.35\);opacity:0\}/,'    100%{transform:translateX(-204.58px) scale(1);opacity:1}').replaceAll('87%,100%{transform:translateX(-398px)}','100%{transform:translateX(0)}').replace('87%,100%{transform:translateX(199px)}','100%{transform:translateX(-204.58px)}'):build}
  @media(prefers-reduced-motion:reduce){*{animation:none!important}}
</style>
<defs>
  <linearGradient id="signal" gradientUnits="userSpaceOnUse" x1="${-a}" y1="${dy}" x2="${a}" y2="${-dy}">${ink}</linearGradient>
  <linearGradient id="letters" gradientUnits="userSpaceOnUse" x1="138" y1="88.135" x2="524.16" y2="39.865">${ink}</linearGradient>
</defs>
${home?'':'<rect width="100%" height="100%" fill="#fbfcfd"/>'}
<svg width="100%" height="100%" viewBox="-352 -354 704 708">
  <g class="type"><g transform="translate(-268.58 -64)" fill="url(#letters)">
    ${word.map((glyph,i)=>glyph.replace('<path ','<path class="g'+i+'" ')).join('\n    ')}
  </g></g>
  <g class="signature" transform="translate(-204.58 0)">
    <g class="tilt" fill="none" stroke="url(#signal)" stroke-linecap="round" stroke-linejoin="round" stroke-width="${weight}">
      <path class="pen" d="${path(1)}"/>
      <path class="pen" d="${path(-1)}"/>
    </g>
  </g>
</svg>
</svg>`;
}

writeFileSync(new URL('../public/assets/echo/intro.svg',import.meta.url),generateEcho(params));
