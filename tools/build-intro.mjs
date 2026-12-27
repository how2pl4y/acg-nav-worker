import {writeFileSync} from 'node:fs';
const params = { u:32, rise:4, h:18, pole:64, weight:6, seconds:2.8, home:true };
// 1017 号回响。局部原点取自原始画布的 (64, 64)。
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
  const word="<path d=\"M138.0 92.0V83.714304H154.571392V50.57152H146.285696V42.285824000000005H154.571392V34.000128000000004H162.857088V83.714304H179.42848V92.0H138.0Z\"/>\n<path d=\"M197.399696 92.0V83.714304H222.256784V92.0H197.399696ZM205.685392 67.142912V58.857216H213.971088V67.142912H205.685392ZM189.114 83.714304V42.285824000000005H197.399696V67.142912H205.685392V75.428608H197.399696V83.714304H189.114ZM222.256784 83.714304V58.857216H213.971088V50.57152H222.256784V42.285824000000005H230.54248V83.714304H222.256784ZM197.399696 42.285824000000005V34.000128000000004H222.256784V42.285824000000005H197.399696Z\"/>\n<path d=\"M240.229 92.0V83.714304H256.800392V50.57152H248.51469600000001V42.285824000000005H256.800392V34.000128000000004H265.086088V83.714304H281.65748V92.0H240.229Z\"/>\n<path d=\"M307.914392 92.0V67.142912H316.200088V92.0H307.914392ZM316.200088 67.142912V58.857216H324.485784V67.142912H316.200088ZM324.485784 58.857216V42.285824000000005H299.628696V50.57152H291.343V34.000128000000004H332.77148V58.857216H324.485784Z\"/>\n<path d=\"M400.45732 61.066872V57.20018399999999H342.457V61.066872H357.923752V64.93356H354.05706399999997V68.800248V72.66693599999999H384.990568V76.533624V80.400312V84.267H381.12388V88.13368799999999H377.257192V92.00037599999999H381.12388V88.13368799999999H384.990568V84.267H388.857256V80.400312V76.533624V72.66693599999999V68.800248H357.923752V64.93356H361.79044V61.066872H400.45732ZM377.257192 88.13368799999999V84.267H373.39050399999996V88.13368799999999H377.257192ZM354.05706399999997 49.466808V53.333496H388.857256V49.466808V45.60012V41.73343199999999V37.866744V34.000056H354.05706399999997V37.866744V41.73343199999999V45.60012V49.466808ZM357.923752 49.466808V45.60012V41.73343199999999V37.866744H384.990568V41.73343199999999V45.60012V49.466808H357.923752Z\"/>\n<path d=\"M418.152544 87.857H455.438176V91.999848H459.58102399999996V87.857V83.714152V79.571304V75.428456V71.285608V67.14276V62.999912V58.857064V54.714216V50.571368V46.42852V42.285672V38.142824000000005V33.999976000000004H414.00969599999996V38.142824000000005V42.285672V46.42852V50.571368V54.714216V58.857064V62.999912V67.14276V71.285608V75.428456V79.571304V83.714152V87.857V91.999848H418.152544V87.857ZM418.152544 83.714152V79.571304V75.428456V71.285608V67.14276V62.999912V58.857064V54.714216V50.571368V46.42852V42.285672V38.142824000000005H455.438176V42.285672V46.42852V50.571368V54.714216V58.857064V62.999912V67.14276V71.285608V75.428456V79.571304V83.714152H418.152544ZM426.43824 71.285608V75.428456H447.15247999999997V71.285608V67.14276V62.999912V58.857064V54.714216V50.571368V46.42852H426.43824V50.571368V54.714216V58.857064V62.999912V67.14276V71.285608ZM430.58108799999997 71.285608V67.14276V62.999912V58.857064V54.714216V50.571368H443.009632V54.714216V58.857064V62.999912V67.14276V71.285608H430.58108799999997Z\"/>\n<path d=\"M495.160144 88.375024V92.00004799999999H498.785168V88.375024V84.75V81.124976V77.49995200000001V73.874928V70.249904V66.62488V62.999856V59.374832V55.749808V52.124784000000005V48.49976H520.535312V52.124784000000005V55.749808V59.374832V62.999856V66.62488V70.249904V73.874928V77.49995200000001V81.124976V84.75V88.375024H516.910288V92.00004799999999H520.535312V88.375024H524.160336V84.75V81.124976V77.49995200000001V73.874928V70.249904V66.62488V62.999856V59.374832V55.749808V52.124784000000005V48.49976V44.874736H506.035216V41.249712H502.41019200000005V44.874736H495.160144V48.49976V52.124784000000005V55.749808V59.374832V62.999856V66.62488V70.249904V73.874928V77.49995200000001V81.124976V84.75V88.375024ZM516.910288 88.375024V84.75H513.285264V88.375024H516.910288ZM480.660048 73.874928H487.910096V77.49995200000001H491.53512V73.874928V70.249904V66.62488V62.999856V59.374832V55.749808V52.124784000000005V48.49976V44.874736V41.249712H477.035024V44.874736V48.49976V52.124784000000005V55.749808V59.374832V62.999856V66.62488V70.249904V73.874928V77.49995200000001H480.660048V73.874928ZM502.41019200000005 73.874928V77.49995200000001H516.910288V73.874928V70.249904V66.62488V62.999856V59.374832V55.749808H502.41019200000005V59.374832V62.999856V66.62488V70.249904V73.874928ZM506.035216 73.874928V70.249904V66.62488V62.999856V59.374832H513.285264V62.999856V66.62488V70.249904V73.874928H506.035216ZM480.660048 70.249904V66.62488V62.999856V59.374832V55.749808V52.124784000000005V48.49976V44.874736H487.910096V48.49976V52.124784000000005V55.749808V59.374832V62.999856V66.62488V70.249904H480.660048ZM506.035216 41.249712H509.66024000000004V37.624688000000006V33.999664H506.035216V37.624688000000006V41.249712Z\"/>".split("\n");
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
<title id="title">1017号回响</title>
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
