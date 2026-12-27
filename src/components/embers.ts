const width = 1859, height = 846
const clamp = (x:number) => Math.min(1,Math.max(0,x))
function smooth(x:number) {
  const t = clamp(x)
  return t*t*(3-2*t)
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
  const particles = Array.from({length:low?18:48},()=>{
    const life = 6+Math.random()*6
    return {
      x:Math.random()*width, y:810+Math.random()*70, depth:.4+Math.random()*.7,
      life, offset:Math.random()*life, phase:Math.random()*Math.PI*2,
      vx:(Math.random()-.5)*36, vy:28+Math.random()*42,
    }
  })
  function render(time:number, pointer:{x:number;y:number;strength:number}) {
    if (!ctx || !haze) return
    ctx.setTransform(canvas.width/width,0,0,canvas.height/height,0,0)
    ctx.clearRect(0,0,width,height)
    // Render the soft veil at low resolution, keeping the sparks razor sharp.
    const reveal = (time-.75)/3.35
    for(let row=0,k=0; row<fog.height; row++){
      const y = row/fog.height
      for(let col=0; col<fog.width; col++, k+=4) {
        const x = col/fog.width
        const n = noise(10*x,6*y+time*.19)
        const curl = noise(22*x+n,13*y+time*.34)+.5*noise(49*x,28*y+time*.48)
        const distance = Math.abs(x-.71)*2.8 + Math.abs(y-.48)*.55
        const light = smooth((reveal-distance*.46 + .06*curl + .08*n)*1.45)
        // Taller flame tongues curl with the slower smoke near the edges.
        const fire = y>.67 ? clamp((y-.84+n*.13+curl*.1+
          noise(56*x+curl,11*y+time*.72)*.12)*5.5) : 0
        const heat = fire*fire*(.16+.2*Math.abs(x-.52))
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
    // A broad wash of reflected light, with no point flashes on the teeth.
    const warmth = smooth((time-1.2)/3)
    glow(1320,552,420,warmth*(.052+.012*Math.sin(time*1.15)))
    if(!low && pointer.strength>.01){
      glow(pointer.x*width,pointer.y*height,250,pointer.strength*warmth*.075)
    }
    for(const p of particles){
      const age = (time+p.offset)%p.life
      const x = p.x+p.depth*(p.vx*age+16*Math.sin(age*.85+p.phase))
      const y = p.y-p.depth*p.vy*age
      const brightness = Math.sin(Math.PI*age/p.life)**2 * (.32+.06*Math.cos(p.phase+age*1.8))
      if(!low && p.depth>.85) glow(x,y,12,brightness*.22)
      ctx.globalAlpha = brightness
      ctx.lineWidth = p.depth*1.9
      ctx.strokeStyle = '#d48654'
      ctx.beginPath()
      ctx.moveTo(x,y)
      ctx.lineTo(x-p.vx*.028*p.depth,y+p.depth*3)
      ctx.stroke()
    }
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
  }
  return render
}
