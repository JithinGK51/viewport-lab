// Draw one deterministic landscape at each viewport's own aspect ratio.
const canvas = document.querySelector('canvas');
const ctx = canvas.getContext('2d');
function paint() {
  const w = canvas.width = canvas.clientWidth;
  const h = canvas.height = canvas.clientHeight;
  let seed = 128;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  ['#fff5de','#ffe2b8','#ffaf78','#f2734b'].forEach((c,i) => sky.addColorStop(i/3,c));
  ctx.fillStyle = sky;
  ctx.fillRect(0,0,w,h);
  const sun = w * .74;
  ctx.fillStyle = '#ff6238';
  ctx.beginPath();
  ctx.arc(sun,h*.61,Math.min(w*.14,h*.115),0,Math.PI*2);
  ctx.fill();
  function pine(x,y,size) {
    ctx.beginPath();
    ctx.moveTo(x,y-size);
    for (let j=1;j<=12;j++) {
      ctx.lineTo(x+size*j*(.009+random()*.01),y-size+j*size/12);
      ctx.lineTo(x+size*j*.006,y-size+(j-.5)*size/12);
    }
    for (let j=12;j>0;j--) {
      ctx.lineTo(x-size*j*(.009+random()*.01),y-size+j*size/12);
      ctx.lineTo(x-size*j*.006,y-size+(j-.5)*size/12);
    }
    ctx.fill();
  }
  function ridge(color,points,trees=0) {
    ctx.fillStyle=color;
    let noise=0;
    for(let x=0;x<w;x++){
      const t=x/w*(points.length-1), j=Math.floor(t);
      noise=noise*.965+(random()-.5)*4;
      const y=(points[j]+(points[j+1]-points[j])*(t-j))*h+noise+Math.sin(x*.04)*3;
      ctx.fillRect(x,y,1,h-y);
      if(trees && random()<.38) pine(x,y+6,h*trees*(.15+random()));
    }
  }
  ridge('#f69561',[.47,.56,.52,.59,.65,.61,.67,.68,.62,.59,.51,.57]);
  ridge('#e96c43',[.56,.6,.58,.64,.7,.69,.73,.69,.64,.67,.62]);
  ridge('#bf4732',[.6,.65,.69,.74,.76,.74,.71,.68,.65,.62],.019);
  ridge('#84342c',[.65,.7,.74,.78,.8,.79,.77,.74,.7],.04);
  ctx.fillStyle='#ffab6b';
  ctx.fillRect(0,h*.8,w,h*.2);
  for(let j=0;j<900;j++){
    const x=random()*w;
    ctx.fillStyle=Math.abs(x-sun)<random()*w*.075?'#ffdc95':'#e8724777';
    ctx.fillRect(x,h*(.8+random()*.2),random()*w*.06,random()*2);
  }
  ridge('#50292a',[.69,.77,.82,.86,1.06,1.1,1.1,.89,.82,.77],.075);
  ridge('#222126',[.8,.88,.93,.96,.99,1.05,1.1,1.1,.99,.91,.84],.065);
  for(let j=0;j<60;j++){
    const t=random()**2*.21;
    pine((random()<.5?t:1-t)*w,h*(.94+ t*.3),h*(.07+random()*(.38-1.65*t)));
  }
  for(let j=0;j<7;j++){
    const x=w*(.13+random()*.17),y=h*(.43+random()*.09),r=4+random()*7;
    ctx.beginPath();ctx.moveTo(x-r,y-r*.45);ctx.quadraticCurveTo(x,y-r*.22,x,y+r*.43);
    ctx.quadraticCurveTo(x+r*.4,y-r*.35,x+r,y-r*.7);ctx.lineTo(x,y);ctx.fill();
  }
  const pixels=ctx.getImageData(0,0,w,h);
  for(let i=0;i<pixels.data.length;i+=4){
    const n=(random()-.5)*17;
    for(let j=0;j<3;j++) pixels.data[i+j]+=n;
  }
  ctx.putImageData(pixels,0,0);
}
new ResizeObserver(paint).observe(canvas);
