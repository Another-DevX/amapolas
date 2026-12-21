const fs=require('fs'),views=require('./views.cjs'),flows=require('./flows.cjs'),make=require('./ui.cjs')
let data={},used=new Set(),file=(name,v)=>fs.writeFileSync(name,v)
for(let [i,v] of views.entries()){
 const pair=[false,true].map(m=>make(v,m))
 if(JSON.stringify(pair[0].links)!==JSON.stringify(pair[1].links))throw Error(v.id)
 let name=String(i+1).padStart(2,'0')+'-'+v.id+'.svg'
 for(let [m,folder] of ['real','practica'].entries()){fs.mkdirSync(folder,{recursive:true});file(folder+'/'+name,pair[m].svg)}
 data[v.id]={name,file:name,label:v.name,svg:pair.map(p=>p.svg),links:pair[0].links}
}
let font=(x,y,t,z=26,color='#07372b',family='Arial')=>'<text x="'+x+'" y="'+y+'" font-size="'+z+'" font-family="'+family+'" fill="'+color+'">'+t+'</text>'
let n=views.length,w=3700,h=2120,total=flows.length
let frame=(content,height)=>'<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+height+'" viewBox="0 0 '+w+' '+height+'"><rect width="'+w+'" height="'+height+'" fill="#eee9e1"/>'+content+'</svg>'
let board=font(60,104,'Amapolas   /   Galaxy A37',76,'#07372b','Georgia')+font(60,173,'Google + Stellar     •     '+n+' vistas únicas     /     '+2*n+' variantes     /     10 recorridos y 4 grupos de estados     /     390 × 845',35)
fs.mkdirSync('flujos',{recursive:true})
for(let [i,s] of flows.entries()){
 let num=String(i+1).padStart(2,'0'),name=num+'-'+s.ids[1]+'.svg';s.file=name
 let g=font(60,78,num+'    '+s.title,54,'#07372b','Georgia')+font(60,128,s.desc,30,'#425b50')
 for(let m=0;m<2;m++){
  let y=224+m*955
  g+=font(60,y+39,m?'PRÁCTICA':'REAL',24,m?'#473186':'#064331')
  for(let [j,id] of s.ids.entries()){
   let v=data[id];if(!v)throw Error(id);used.add(id)
   let x=224+430*j
   g+=font(x,y-18,(j+1)+'   '+v.label,23,m?'#473186':'#064331')
   g+='<g id="flow-'+num+'-'+m+'-'+j+'-'+id+'" transform="translate('+x+' '+y+')">'+v.svg[m].split('>').slice(1,-2).join('>')+'></g>'
   if(!s.alt&&j<s.ids.length-1)g+=font(x+397,y+436,'→',24)
  }
 }
 file('flujos/'+name,frame(g,h));board+='<g transform="translate(0 '+(235+i*h)+')">'+g+'</g>'
}
if(used.size!==n)throw Error(views.filter(v=>!used.has(v.id)).map(x=>x.id))
file('Amapolas-A37.svg',frame(board,235+h*total))
file('Amapolas-A37.html',fs.readFileSync('template.html','utf8').replace('/*VIEWS*/',()=>JSON.stringify(data)).replace('/*FLOWS*/',()=>JSON.stringify(flows)))
console.log(n,'unique',total,'sets',flows.reduce((a,f)=>a+f.ids.length,0),'steps')
