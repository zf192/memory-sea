// 把 public/index.html 里刚改的「暂停 / 换站」区块同步到三个已构建的 HTML。
// 做法：按同一对锚点在源文件里截出新区块，替换目标文件里对应区间的内容。
// 这样脚本里不用内嵌任何带引号/反引号的代码，也不会漏改。
import fs from 'node:fs';

const src = fs.readFileSync('public/index.html', 'utf8');
const targets = [
  'workbuddy-sea.html',
  'workbuddy-sea-AutoView.html',
  'workbuddy-sea-AutoView-withoutJson.html',
];

const regions = [
  ['样式：暂停态按钮', '  #flight .fhead button {', '  #flight .fbar {'],
  ['状态与暂停函数', '  const flight = {', '  const FLIGHT_NAME = { planet:'],
  ['startOrbit 重置', "    flight.mode = 'orbit';", '    flight.orbit = {'],
  ['startFlight 重置', '    flight.mode = mode;', '    focusFly = null;'],
  ['stopFlight 重置', '    flight.mode = null;', '    flight.orbit = null;'],
  ['updateOrbit 暂停', '  function updateOrbit(now) {', '    const dt = Math.min(0.1, (now - flight.last) / 1000 || 0.016);'],
  ['updateFlight 暂停分支', '    if (!leg) { stopFlight(); return; }', '    // 姿态缓慢摆动'],
  ['updateFlight 暂停与 skipHit', '    // 姿态缓慢摆动', '      flight.p = 0;'],
  ['syncHud 暂停提示', '    const title = leg.point.text.replace(', '  function updateFlight(now) {'],
  ['停止→暂停按钮', "  document.getElementById('fStop').addEventListener('click'", '  // 站序：三个按钮'],
  ['空格与方向键', '    if (typing) return;', "    if (event.key === 'u' || event.key === 'U')"],
];

function cut(text, start, end, label) {
  const s = text.indexOf(start);
  if (s < 0) throw new Error(`${label}: 找不到起始锚点`);
  const e = text.indexOf(end, s + start.length);
  if (e < 0) throw new Error(`${label}: 找不到结束锚点`);
  return { s, e, block: text.slice(s, e) };
}

for (const file of targets) {
  let html = fs.readFileSync(file, 'utf8');
  const report = [];
  for (const [label, start, end] of regions) {
    const fresh = cut(src, start, end, `源 ${label}`);
    const old = cut(html, start, end, `${file} ${label}`);
    if (fresh.block === old.block) { report.push(`${label} 已是新版`); continue; }
    html = html.slice(0, old.s) + fresh.block + html.slice(old.e);
    report.push(`${label} 已同步`);
  }
  fs.writeFileSync(file, html);
  console.log(`\n== ${file} ==`);
  console.log(report.join(' · '));
}

// 收尾校验：每个文件都该能搜到这些新符号
for (const file of [...targets, 'public/index.html']) {
  const t = fs.readFileSync(file, 'utf8');
  const need = ['function setPaused', 'function togglePause', 'function landOn', 'function stepLeg', 'function stepStar', 'syncPauseBtn', 'skipHit', 'ArrowLeft'];
  const miss = need.filter((n) => !t.includes(n));
  console.log(`${file}: ${miss.length ? '缺 ' + miss.join(',') : '齐全'}`);
}
