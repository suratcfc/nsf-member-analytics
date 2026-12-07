import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('./sync-tableau-dashboard.mjs',import.meta.url),'utf8');
const ctx={window:{}};vm.createContext(ctx);
vm.runInContext(fs.readFileSync(new URL('../data/tableau-live.js',import.meta.url),'utf8'),ctx);
for(const name of ['sum','formatNumber','formatPercent','averageMoney','latestFindings']){
 const start=source.indexOf('function '+name+'(');const end=source.indexOf('\n}',start)+2;
 vm.runInContext(source.slice(start,end),ctx);
}
const data=ctx.window.NSF_TABLEAU_LIVE;
const input={...data,asOf:data.meta.periodEnd,displayDate:data.meta.dataAsOf};
const findings=ctx.latestFindings(input);
assert.equal(findings.length,9);
assert.ok(!findings.some(f=>/มัธยฐาน/.test(f.title)));
assert.ok(findings.every(f=>f.title&&f.body&&!/NaN|undefined/.test(f.title+f.body)));
const partial={...input,months:input.months.map(m=>({...m,members:m.key===input.asOf.slice(0,7)?999999999:m.members}))};
assert.equal(ctx.latestFindings(partial).at(-1).title,findings.at(-1).title,'partial month excluded from peak comparison');
if(process.argv.includes('--refresh')){
 data.findings=findings;
 fs.writeFileSync(new URL('../data/tableau-live.js',import.meta.url),'/* Generated from aggregate-only Tableau VDS queries. Do not edit manually. */\nwindow.NSF_TABLEAU_LIVE = '+JSON.stringify(data,null,2)+';\n');
}
console.log('Verified nine findings; no median card; partial month excluded.');
console.log(findings.map(f=>f.title).join('\n'));
