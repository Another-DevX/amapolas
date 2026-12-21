const icons=require('./icons.json')
const themes=[
{ink:'#07372b',cta:'#064331',light:'#fbefda',soft:'#e6eddc',bg:'#fffbf5',line:'#dbdace',accent:'#b53920',petal:'#e4532b',shade:'#9c2714',leaf:'#748041',stem:'#475727'},
{ink:'#302256',cta:'#473186',light:'#ece5ff',soft:'#e7e2f5',bg:'#faf8ff',line:'#d5cee9',accent:'#6a37ad',petal:'#9867d8',shade:'#562488',leaf:'#816ba5',stem:'#4f477c'}]
function screen(page,practice){
const C=themes[+practice],{ink,cta,light,soft,bg,line,accent,petal,shade,leaf,stem}=C;
let data='',links=[];
const add=s=>data+=s, group=(s,inside)=>{add('<g transform="'+s+'">');inside();add('</g>')},rect=(x,y,w,h,r,fill,stroke='none',sw=1)=>add(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`),path=(d,fill,stroke='none',sw=1)=>add(`<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round"/>`),dot=(x,y,r,f)=>add(`<circle cx="${x}" cy="${y}" r="${r}" fill="${f}"/>`);
function text(s,y,z=21,x=195,b=0,align='middle',color=ink,serif=false){add(`<text x="${x}" y="${y}" text-anchor="${align}" fill="${color}" font-size="${z}" font-weight="${b?700:400}" font-family="${serif?'Georgia,DejaVu Serif,serif':'Arial,DejaVu Sans,sans-serif'}">${s}</text>`)}
function icon(n,x,y,z=24,col=ink){if(!icons[n])throw Error(n);add(`<g transform="translate(${x-z/2} ${y-z/2}) scale(${z/24})" fill="none" stroke="${col}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${icons[n]}</g>`)}
function link(id,x,y,w,h,label){if(id)links.push({id,x,y,w,h,label})}
function flower(x,y,s=1){group(`translate(${x} ${y}) scale(${s}) rotate(-11)`,()=>{
path('M0 0 Q-3 -39 10 -41 Q22 -46 33 -37 Q52 -30 50 -7 Q52 16 32 25 Q22 31 8 20Z',petal)
path('M-1 -1 Q-26 -43 -36 -26 Q-48 -26 -48 -14 Q-60 -2 -48 4 Q-49 12 -29 13 L-9 12Z',petal)
path('M-7 -2 Q-43 9 -39 26 Q-37 35 -24 35 Q-13 46 1 39 Q17 39 13 21 L9 5Z',accent)
path('M-4 6 Q17 -21 45 -9 Q38 16 24 16 L4 13Z',accent)
path('M-13 0Q-7 -14 7 -10Q18 -7 12 6Q7 15 -8 11Q-16 7 -13 0','#180f0b')})}
function plant(x,y,s){group(`translate(${x} ${y}) scale(${s})`,()=>{
path('M0 0 Q32 43 5 140','none',stem,4)
path('M11 107 Q-4 89 -27 79 Q-44 71 -49 57 Q-54 43 -67 37 Q-33 42 -21 59 Q-12 70 11 107 M11 108 Q-6 96 -29 108 Q-42 116 -59 113 L-87 118 Q-69 88 -46 89 Q-21 88 11 108 M16 79 Q25 64 25 49 Q25 22 34 7 L34 48 Q27 61 16 79',leaf)
path('M11 107 Q-19 72 -61 40 M11 107 Q-34 91 -80 114 M16 79L32 26 M-24 71L-29 53 M-13 86L-32 76 M-33 100L-49 109 M-42 102L-60 97','none',stem,1.1)
path('M0 5 Q-29 20 -58 7 L-80 -4 Q-99 -11 -89 -27 Q-94 -44 -77 -47 Q-75 -70 -48 -74 Q-26 -93 -6 -80 Q9 -98 26 -86 Q34 -81 34 -68 L34 -32 Q25 -8 0 5',petal)
path('M0 5 Q-24 -40 -7 -80 Q13 -96 27 -84 Q34 -78 34 -67 L34 -32 Q26 -12 0 5 M0 5 Q-11 16 -39 11 Q-62 7 -81 -6 Q-45 1 -25 -2 Q-65 -23 -77 -46 Q-55 -26 0 5',accent)
add('<g opacity=".25">');for(let [a,b] of [[-88,-26],[-77,-44],[-65,-64],[-43,-75],[-25,-81],[-6,-79],[9,-86],[25,-78],[33,-52]])path('M0 4 Q'+(a*.67)+' '+(b*.44)+' '+a+' '+b,'none',shade,.9);add('</g>')
path('M-22 -7 Q-14 -23 6 -19 Q12 5 -1 6 Q-12 6 -22 -7','#20200e')
for(let j=0;j<10;j++){let a=-2.83+j*.19;let xx=-3+20*Math.cos(a),yy=-1+21*Math.sin(a);path('M-3 0 L'+xx+' '+yy,'none','#201708',1.6);dot(xx,yy,1.6,'#171408')}
})}
function btn(s,y,id,style=0,x=22,w=346,ic=''){let col=style?ink:'#ffffff';rect(x,y,w,58,15,style===2?'none':style?bg:cta,style===1?cta:'none',1.5);if(ic)icon(ic,x+28,y+29,23,col);text(s,y+36,20,x+w/2+(ic?12:0),1,'middle',col,true);link(id,x,y,w,58,s)}
function row(s,y,id,ic,sub='',val=''){icon(ic,42,y+29);text(s,y+(sub?23:36),19,69,1,'start');if(sub)text(sub,y+47,15,69,0,'start');if(val)text(val,y+36,18,365,1,'end');else if(id)icon('ChevronRight',354,y+29,20);rect(23,y+61,344,1,0,line);link(id,20,y,350,61,s)}
function amount(s,y,size=56){text(s,y,size,195,1,'middle',ink,true)}
function note(s,y,z=19){s.split('|').forEach((v,i)=>text(v,y+i*(z+8),z))}
function header(s,back){if(back){icon('ArrowLeft',36,123,27);link(back,9,98,53,52,'Volver')}text(s,132,s.length>18?23:27,195,1,'middle',ink,true)}
function brand(){flower(43,119,.41);text('Amapolas',131,31,73,1,'start',ink,true);icon('Bell',349,120,26);link('menu',322,94,54,52,'Menú')}
function home(){brand();rect(20,166,350,221,22,light);plant(330,253,.953);text('Disponible',220,21,40,0,'start',ink,true);icon('Eye',178,213,21);link(page.id==='hidden'?'home':'hidden',151,188,50,50,'Ocultar saldo');text(page.id==='hidden'?'••••••':'$84.000',285,46,38,1,'start',ink,true);text('Ver movimientos',352,18,40,0,'start',ink,true);icon('ChevronRight',228,346,19);link('history',31,316,220,60,'Movimientos');btn('Cobrar',410,'charge',0,20,168,'ArrowDownLeft');btn('Enviar',410,'recipient',0,201,169,'ArrowUpRight');row('Apartados',500,'pots','Layers');row('Ingresar o retirar',566,'ramp','Wallet')}
function summary(rows,y=184){rect(22,y,346,rows.length*54+16,19,light);rows.forEach(([a,b],i)=>{text(a,y+42+i*54,17,39,0,'start');text(b,y+42+i*54,18,350,1,'end')})}
function cursor(x,y){group(`translate(${x} ${y}) rotate(-13)`,()=>path('M0 0 L5 36 L14 26 L21 39 L29 35 L21 23 L35 22 Z',accent,'white',2.5))}
function guide(phrase){rect(21,635,348,82,18,soft);icon('Volume2',46,677,22);phrase.split('|').forEach((v,i)=>text(v,669+i*24,16,67,0,'start'));icon('X',344,677,18);link('home',323,649,46,55,'Cerrar')}
function keypad(next){for(let i=0;i<12;i++){let x=75+i%3*120,y=354+Math.floor(i/3)*64;if(i===9)continue;rect(x-51,y-26,102,53,13,light);if(i===11)icon('Delete',x,y);else text(String(i===10?0:i+1),y+10,28,x,1)}btn('Revisar',620,next)}
function state(ic,title,msg,button,id){dot(195,257,52,soft);icon(ic,195,257,48);text(title,364,title.length>19?24:29,195,1,'middle',ink,true);note(msg,414);btn(button,614,id)}
function qr(){rect(75,292,240,240,12,'white');let seed=983;for(let i=0;i<29;i++)for(let j=0;j<29;j++){let a=i>=22?i-22:i,b=j>=22?j-22:j;seed=seed*16807%2147483647;let m=(a<7&&b<7&&(i<7||j<7))?a*b===0||a===6||b===6||(a>1&&b>1&&a<5&&b<5):seed%2;if(m)rect(93.5+7*i,310.5+7*j,7,7,0,'#151910')}flower(195,411,.32)}
rect(0,0,390,845,23,bg);text('10:42',28,15,46,1);icon('Signal',318,21,18);icon('Wifi',292,21,18);icon('BatteryFull',347,21,22)
const ui={home,rect,text,amount,note,header,brand,summary,cursor,guide,keypad,state,qr,icon,btn,row,flower,plant,link,dot,ink,accent,light,soft,cta,bg};
page.draw(ui)
if(practice){rect(0,42,390,48,0,cta);text('PRÁCTICA  ·  Sin dinero real',73,19,195,1,'middle','white')}
dot(195,762,34,line);dot(195,762,32,light);flower(195,761,.40);text('Guía',817,16,195,1);link(page.id.startsWith('help')?'home':page.help||'help',146,725,98,104,'Guía');rect(144,835,102,4,3,ink);
return {svg:'<svg xmlns="http://www.w3.org/2000/svg" width="390" height="845" viewBox="0 0 390 845">'+data+'</svg>',links}}
module.exports=screen
