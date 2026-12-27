// Artwork coordinates. The two paths meet at the centre of the upper lip.
const width = 1859, height = 846
const rim = [
  [[1320,393],[1200,365],[1070,324],[943,271],[856,213],[794,179]],
  [[1320,393],[1453,359],[1572,309],[1701,246],[1780,203],[1840,158]],
]
const clamp = (x:number) => Math.min(1,Math.max(0,x))
function smooth(x:number) {
  const t = clamp(x)
  return t*t*(3-2*t)
}
function point(side:number, t:number) {
  const s = clamp(t)*5
  const i = Math.min(4,Math.floor(s))
  const [x,y] = rim[side][i], [u,v] = rim[side][i+1]
  return [x+(u-x)*(s-i), y+(v-y)*(s-i)]
}

// Periodic, bilinearly interpolated value noise for the travelling shadow.
function noiseField() {
  const values = Float32Array.from({length:256*256},()=>Math.random()-.5)
  return (x:number,y:number) => {
    const i = Math.floor(x), j = Math.floor(y)
    const a = i&255, b = (i+1)&255, c = (j&255)<<8, d = ((j+1)&255)<<8
    const u = smooth(x-i), v = smooth(y-j)
    return (values[a+c]*(1-u)+values[b+c]*u)*(1-v) + (values[a+d]*(1-u)+values[b+d]*u)*v
  }
}

export function paintScene(canvas:HTMLCanvasElement, low:boolean) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const noise = noiseField()
  const fog = document.createElement('canvas')
  fog.width = low ? 112 : 224
  fog.height = Math.round(fog.width*height/width)
  const haze = fog.getContext('2d')
  if (!haze) return
  const pixels = haze.createImageData(fog.width,fog.height)
  const particles = Array.from({length:low?52:148},(_,i)=>{
    const burst = i%3===0
    const depth = .35+Math.random()**2
    const position = Math.random()
    const side = i%2
    const [x,y] = burst ? point(side,position) : [Math.random()*width,810+Math.random()*70]
    const life = burst ? .5+Math.random()*1.1 : 3+Math.random()*5
    return {x,y,depth,life,burst,
      birth:burst ? .9+1.35*position : -Math.random()*life,
      vx:burst ? (side?1:-1)*(45+Math.random()*195) : (Math.random()-.5)*95,
      vy:burst ? 80+Math.random()*255 : 45+Math.random()*83, phase:Math.random()*6.28}
  })
  function render(time:number, pointer:{x:number;y:number;strength:number}) {
    if (!ctx || !haze) return
    ctx.setTransform(canvas.width/width,0,0,canvas.height/height,0,0)
    ctx.clearRect(0,0,width,height)
    // Render the soft veil at low resolution, keeping the sparks razor sharp.
    const reveal = (time-1.1)/2.05
    for(let row=0,k=0; row<fog.height; row++){
      const y = row/fog.height
      for(let col=0; col<fog.width; col++, k+=4) {
        const x = col/fog.width
        const n = noise(10*x,6*y+time*.42)
        const curl = noise(22*x+n,13*y+time*.8)+.5*noise(49*x,28*y+time*1.1)
        const distance = Math.abs(x-.71)*2.8 + Math.abs(y-.48)*.55
        const light = smooth((reveal-distance*.66 + .11*curl + .18*n)*2.6)
        // Taller flame tongues curl with the slower smoke near the edges.
        const fire = y>.67 ? clamp((y-.84+n*.13+curl*.1+
          noise(56*x+curl,11*y+time*1.85)*.12)*5.5) : 0
        const heat = fire*fire*(.42+.5*Math.abs(x-.52))
        const smoke = clamp(.45+curl*.43+n*.57)
        pixels.data[k] = 4+light*smoke*24+heat*176
        pixels.data[k+1] = 3+heat*39
        pixels.data[k+2] = 5+light*smoke*3
        pixels.data[k+3] = 255*(1-light)+light*(smoke*63+heat*90)
      }
    }
    haze.putImageData(pixels,0,0)
    ctx.drawImage(fog,0,0,width,height)
    ctx.globalCompositeOperation = 'lighter'
    const glow = (x:number,y:number,r:number,intensity:number) => {
      const g = ctx.createRadialGradient(x,y,0,x,y,r)
      g.addColorStop(0,'#ffb054')
      g.addColorStop(.15,'#ff4514')
      g.addColorStop(1,'#a4000000')
      ctx.globalAlpha = clamp(intensity)
      ctx.fillStyle = g
      ctx.fillRect(x-r,y-r,2*r,2*r)
    }
    const progress = (time-.9)/1.35
    if(progress>0 && progress<2){
      for(const side of [0,1]){
        for(let i=0;i<80;i++){
          const t = progress-i/80
          if(t<0 || t>1) continue
          const [x,y] = point(side,t)
          const [u,v] = point(side,t-.015)
          ctx.lineWidth = 1+2*(1-i/80)
          ctx.globalAlpha = (1-i/80)**2
          ctx.strokeStyle = i<10?'#ffd998':'#e62d0d'
          ctx.beginPath()
          ctx.moveTo(x,y)
          ctx.lineTo(u,v)
          ctx.stroke()
        }
        const [x,y]=point(side,progress)
        glow(x,y,74,.86*(1-smooth((progress-1)*3)))
      }
    }
    const pulse = Math.exp(-(((time-2.85)/.48)**2))
    glow(1320,552,380,pulse*.36+smooth(time-2)*(.09+.045*Math.sin(time*2.7)))
    for(const [x,y,delay] of [[1075,398,2.4],[1573,369,2.65],[1486,531,2.87],[1156,554,3.04]]){
      const shine = Math.exp(-(((time-delay)/.14)**2))
      if(shine>.01) glow(x,y,78,shine*.77)
    }
    if(time>3 && !low){
      // A low firelight sweeps the enamel as the torch follows the pointer.
      const strength = pointer.strength*smooth(time-3)
      const x = 1320 + Math.sin(time*.82)*286
      const y = 486 - ((x-1320)/28)**2
      glow(x,y,125,(1-strength)*.09)
      if(strength>.01) glow(pointer.x*width,pointer.y*height,184,strength*.25)
    }
    for(const p of particles){
      const age = p.burst ? time-p.birth : (time-p.birth)%p.life
      if(age<0 || age>p.life) continue
      const x = p.x+p.depth*(p.vx*age+16*Math.sin(age*2+p.phase))
      const y = p.y-p.depth*(p.vy*age-(p.burst?90*age*age:0))
      const brightness = p.burst ? (1-age/p.life)**2 : Math.sin(Math.PI*age/p.life)*(.7+.3*Math.cos(p.phase+age*7))
      if(!low && p.depth>1) glow(x,y,10,brightness*.38)
      ctx.globalAlpha = brightness
      ctx.lineWidth = p.depth*2
      ctx.strokeStyle = p.burst?'#ffbf6a':'#ff611e'
      ctx.beginPath()
      ctx.moveTo(x,y)
      ctx.lineTo(x-p.vx*.028*p.depth,y+p.depth*(p.burst?8:4))
      ctx.stroke()
    }
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
  }
  return render
}
