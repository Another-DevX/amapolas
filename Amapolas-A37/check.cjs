const fs=require('fs'),sharp=require('sharp')
;(async()=>{for(let f of fs.readdirSync('flujos')){let img=sharp('flujos/'+f);await img.resize(1040).png().toBuffer();if(f.startsWith('01'))await sharp('flujos/'+f).extract({left:0,top:0,width:1530,height:2090}).resize(850).png().toFile('Amapolas-Acceso.png')}
new Function(fs.readFileSync('Amapolas-A37.html','utf8').split('<script>')[1].split('</script>')[0])
})()
