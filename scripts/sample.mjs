import { items, itemPools, rollBuild, validateBuild, heroes, roles, pick } from '../src/model.ts'
const n = 100000
const stats = Object.fromEntries(items.map(item => [item.key, {
  count:0, repeats:0, last:0, first:0, categories:new Set(itemPools.flatMap((p,i)=>p.includes(item)?[['boots','damage','damage','farm','random','random'][i]]:[])).size,
  slots:Array(6).fill(0)
}]))
let previous=[], hero, role
const distributions=[{},{}]
for(let i=1;i<=n;i++){
  const protect=process.argv.includes('--protect')
  const build=rollBuild(itemPools,undefined,protect?previous:[])
  if(!validateBuild(build))throw Error('invalid')
  if(protect && build.some(x=>previous.includes(x)))throw Error('repeat')
  previous=build
  hero=pick(heroes.filter(x=>!protect||x!==hero))
  role=pick(roles.filter(x=>!protect||x!==role))
  for(const [j,obj] of [hero,role].entries()){
    const table=distributions[j]
    table[obj.name]=(table[obj.name]||0)+1
  }
  build.forEach(({key},slot)=>{
    const row=stats[key]
    if(row.last && row.last===i-1)row.repeats++
    row.first ||= i
    row.last=i
    row.count++
    row.slots[slot]++
  })
}
for(const row of Object.values(stats)){
  row.meanInterval=row.count>1?+((row.last-row.first)/(row.count-1)).toFixed(3):null
  row.percent=row.count/1000
  row.slots=row.slots.map(x=>x/1000)
  delete row.last
  delete row.first
}
console.log(JSON.stringify({n,stats,distributions},null,2))
