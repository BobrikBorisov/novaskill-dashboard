// E2E-проверка дашборда: node tests/e2e.js [url]  (нужен playwright-core и Chromium)
const path=require('path'),fs=require('fs');
const {chromium}=require(process.env.PW_CORE||'playwright-core');
const url=process.argv[2]||'file://'+path.resolve(__dirname,'../index.html');
const shots=process.env.SHOTS||'/tmp/shots';fs.mkdirSync(shots,{recursive:true});
let pass=0,fail=0;const ok=(c,m)=>{c?pass++:fail++;console.log((c?'  ✓ ':'  ✗ ')+m)};
(async()=>{
 const b=await chromium.launch(process.env.CHROME?{executablePath:process.env.CHROME}:{});
 for(const [w,h] of [[1440,900],[768,1024],[390,844],[360,740]]){
  console.log(`\n# ${w}×${h}`);
  const ctx=await b.newContext({viewport:{width:w,height:h},reducedMotion:'reduce',hasTouch:w<500,isMobile:w<500,colorScheme:'light'});
  const pg=await ctx.newPage();const errs=[];
  pg.on('pageerror',e=>errs.push(String(e)));pg.on('console',m=>m.type()==='error'&&!/fonts\.g/.test(m.text())&&errs.push(m.text()));
  await pg.goto(url,{waitUntil:'networkidle'}).catch(()=>pg.goto(url));
  await pg.waitForTimeout(400);
  const sw=await pg.evaluate(()=>document.documentElement.scrollWidth);
  ok(sw<=w,`нет горизонтального скролла (scrollWidth=${sw})`);
  const tooSmall=await pg.evaluate(()=>[...document.querySelectorAll('svg text')].filter(t=>{const r=t.getBoundingClientRect();return r.width>0&&r.height<9}).length);
  ok(tooSmall===0,`подписи в SVG читаемы (мелких: ${tooSmall})`);
  await pg.screenshot({path:`${shots}/${w}.png`,fullPage:true});
  const t=s=>pg.innerText(s);
  // 1. период
  await pg.click('#periodSeg button[data-p=jun]');await pg.waitForTimeout(50);
  ok(await t('#kWarm')==='92'&&await t('#kHot')==='9','июнь: KPI 92 / 9');
  ok(await t('#sBase')==='6','июнь: штат пересчитан (6)');
  await pg.click('#periodSeg button[data-p=jul]');
  ok((await t('#kWarmD')).includes('+38%'),'июль: дельта +38% к июню');
  await pg.click('#dyn g.col[data-p=aug]');
  ok(await t('#kWarm')==='176'&&(await t('#kWarmD')).includes('+39%'),'клик по столбцу графика → август');
  // 2. воронка
  const d0=await pg.locator('#dots i.paid').count();
  await pg.click('#funnelSeg button[data-f=hot]');
  const d1=await pg.locator('#dots i.paid').count();
  ok(d0===7&&d1===43,`воронка: 7 → 43 оплат из 100 (${d0}→${d1})`);
  ok((await t('#dotsCap')).includes('7,7'),'горячие в августе: ≈7,7 оплат/день');
  // 3. слайдер
  ok(await t('#loadStatus')==='Баланс','7 в смене (август) → баланс');
  await pg.click('.chip[data-set="9.2"]');ok(await t('#loadStatus')==='Резерв'&&(await t('#lPer')).startsWith('5,2'),'9,2 → резерв, 5,2 ч на человека');
  await pg.locator('#mgr').fill('4');ok(await t('#loadStatus')==='Дефицит','4 → дефицит');
  await pg.locator('#mgr').fill('7');
  await pg.click('#daySeg button[data-d=launch]');ok(await t('#loadStatus')==='Дефицит','день запуска при 7 → дефицит');
  await pg.click('.chip[data-set=calc]');ok(await t('#mgrVal')==='17'&&await t('#loadStatus')==='Баланс','запуск по расчёту → 17, баланс');
  await pg.click('#daySeg button[data-d=norm]');await pg.click('.chip[data-set=calc]');
  // 4. штат и график
  ok(await t('#sNeed')==='7'&&await t('#sBase')==='10'&&await t('#sRes')==='12','август: 7 / 10 / 12');
  const bad=await pg.locator('#sched tfoot td.no').count();ok(bad===0,'график 5/2: каждый день хватает людей');
  await pg.click('#resSeg button[data-r="0.3"]');ok(await t('#sRes')==='13','резерв 30% → 13');
  await pg.click('#resSeg button[data-r="0.2"]');
  // сценарии
  await pg.click('.scen[data-s="0"]');ok(await pg.getAttribute('.scen[data-s="0"]','aria-pressed')==='true','сценарий A выбирается');
  await pg.click('.scen[data-s="1"]');
  // термин
  await pg.locator('.term').first().click();ok(await pg.evaluate(()=>document.getElementById('tip').classList.contains('show')),'подсказка к термину открывается');
  await pg.mouse.click(5,300);
  // 5. рекомендация
  await pg.click('#showRec');await pg.waitForTimeout(100);ok(await pg.evaluate(()=>document.getElementById('rec').open),'модалка рекомендации открывается');
  await pg.screenshot({path:`${shots}/${w}-modal.png`});
  await pg.click('#closeRec');ok(!(await pg.evaluate(()=>document.getElementById('rec').open)),'модалка закрывается');
  // тема
  const bg0=await pg.evaluate(()=>getComputedStyle(document.body).backgroundColor);
  const th0=await pg.getAttribute('html','data-theme');
  await pg.click('#themeBtn');await pg.waitForTimeout(450);
  const th1=await pg.getAttribute('html','data-theme');const bg1=await pg.evaluate(()=>getComputedStyle(document.body).backgroundColor);
  ok(th0!==th1&&bg0!==bg1,`переключатель темы: ${th0} → ${th1}`);
  ok(await pg.evaluate(()=>localStorage.getItem('ns-theme'))===th1,'выбор темы сохраняется');
  const lowC=await pg.evaluate(()=>{const lum=c=>{const m=c.match(/[\d.]+/g).map(Number).slice(0,3).map(v=>{v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4)});return .2126*m[0]+.7152*m[1]+.0722*m[2]};
    const bg=lum(getComputedStyle(document.body).backgroundColor);let bad=[];
    document.querySelectorAll('#dyn text, #gauge text, #funnelSvg text, #rings text, h1, h2, .stat-row b, .kpi .val').forEach(t=>{const st=getComputedStyle(t);const c=t.tagName==='text'||t.tagName==='tspan'?st.fill:st.color;if(!c||!c.startsWith('rgb'))return;
      if(t.closest('#funnelSvg')&&st.fill==='rgb(255, 255, 255)')return;
      const l=lum(c),r=(Math.max(l,bg)+.05)/(Math.min(l,bg)+.05);if(r<3)bad.push((t.textContent||'').slice(0,12)+':'+r.toFixed(1))});return bad});
  ok(lowC.length===0,'контраст текста ≥ 3:1 в тёмной теме'+(lowC.length?' '+lowC.join(', '):''));
  await pg.screenshot({path:`${shots}/${w}-${th1}.png`,fullPage:true});
  await pg.click('#themeBtn');await pg.waitForTimeout(300);
  ok(await pg.getAttribute('html','data-theme')===th0,'тема возвращается обратно');
  // согласованность
  const body=await t('body');ok(body.includes('10 человек')&&body.includes('8 ч 40'),'выводы совпадают с расчётом');
  ok(errs.length===0,'нет ошибок JS'+(errs.length?': '+errs.join(' | '):''));
  await ctx.close();
 }
 await b.close();console.log(`\nИтог: ${pass} passed, ${fail} failed`);process.exit(fail?1:0);
})();
