import {volume} from './audio.js'

const paths = {
  mic:'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0z M5 10v2a7 7 0 0 0 14 0v-2 M12 19v3',
  down:'m6 9 6 6 6-6', up:'M12 20V4m-7 7 7-7 7 7',arrow:'M6 18 18 6M7 6h11v11',
  sound:'M3 9h4l5-4v14l-5-4H3z M16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14',
  muted:'M3 9h4l5-4v14l-5-4H3z M16 9l6 6m0-6-6 6',
  waves:'M3 10v4m4.5-8v12M12 3v18m4.5-13v8M21 10v4',
  messages:'M5 18 2 21V6a3 3 0 0 1 3-3h14a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3z M7 9h10m-10 4h6',
  new:'M13 4H6a3 3 0 0 0-3 3v11a3 3 0 0 0 3 3h11a3 3 0 0 0 3-3v-7 M9 15l1-4L19 2l3 3-9 9z',
  settings:'M9 5 10 2h4l1 3 2 1 3-.5 2 3.5-2 2.5v2L22 16l-2 3.5-3-.5-2 1-1 2h-4l-1-2-2-1-3 .5L2 16l2-2.5v-2L2 9l2-3.5L7 6z M15.5 12.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0',
  lock:'M5 10h14v11H5z M8 10V7a4 4 0 1 1 8 0v3M12 14v3',
  sun:'M3 19h18M6 15a6 6 0 0 1 12 0M2 15h1m18 0h1M12 3v2M4 7l2 2m14-2-2 2',
  coffee:'M3 8h14v6a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5z M17 9h2a3 3 0 1 1 0 6h-2 M6 2v2m4-2v2m4-2v2',
  star:'M10 3c1 6 2 8 8 9-6 1-7 3-8 9-1-6-2-8-8-9 6-1 7-3 8-9ZM19 2v5m-2.5-2.5h5M19 17v4m-2-2h4',
  plus:'M5 12h14M12 5v14', x:'M5 5l14 14M5 19 19 5',stop:'M6 6h12v12H6z',
  refresh:'M21 4v6h-6m6 0a9 9 0 1 0-1 7',
  history:'M4 12a8 8 0 1 0 2-5.3L4 9m0-5v5h5 M12 8v5l3 2',
  reset:'M4 12a8 8 0 1 0 2-5.3L4 9m0-5v5h5',
  arrowLeft:'m14 6-6 6 6 6',
  trash:'M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5',
  micOff:'M3 3l18 18M9 9v3a3 3 0 0 0 5 1m1-3V5a3 3 0 0 0-5.7-1.3M5 10v2a7 7 0 0 0 11.5 5.3M12 19v3',
  pause:'M8 5v14M16 5v14',
  play:'m8 5 11 7-11 7z'
}
export function icon(name) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[name]}"/></svg>`
}
document.querySelectorAll('[data-icon]').forEach(node=>node.innerHTML=icon(node.dataset.icon))

const canvas = document.querySelector('#orb')
const stage = document.querySelector('#stage')
if (canvas && stage) {
  const drawing = canvas.getContext('2d')
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const {sin,cos,PI} = Math
  let last = 0, amplitude = 0

  function paint(time) {
    requestAnimationFrame(paint)
  if (document.hidden || time-last < (reduced.matches ? 145 : 38)) return
  last = time
  const size = Math.round(canvas.clientWidth * Math.min(2,devicePixelRatio))
  if (!size) return
  if (size !== canvas.width) canvas.width = canvas.height = size
  const phase = stage.dataset.phase
  amplitude = amplitude*0.75 + volume()*0.25
  const motion = reduced.matches ? 0.9 : time/2400
  const energy = phase === 'thinking' ? 0.25 + sin(motion*9)*0.13 : amplitude
  const radius = size*(0.344+0.039*energy+0.007*sin(motion*3))
  drawing.setTransform(1,0,0,1,0,0)
  drawing.clearRect(0,0,size,size)
  drawing.translate(size/2,size/2)
  drawing.rotate(-0.34+0.15*sin(motion))
  const glow = drawing.createRadialGradient(0,0,radius*0.1,0,0,radius*1.39)
  glow.addColorStop(0,'#fff9ea')
  glow.addColorStop(.48,'#ffcb9680')
  glow.addColorStop(.68,'#ff946644')
  glow.addColorStop(1,'#ffb97a00')
  drawing.fillStyle=glow
  drawing.fillRect(-size/2,-size/2,size,size)
  const silk = drawing.createLinearGradient(-radius*0.7,-radius,radius*0.32,radius)
  silk.addColorStop(0,'#ffb43e');silk.addColorStop(.36,'#ff8326');silk.addColorStop(.66,'#fc512e');silk.addColorStop(1,'#ec3b2c')
  drawing.strokeStyle = silk
  drawing.lineWidth = size / 660
  for (let layer=0;layer<3;layer++) {
    drawing.save()
    drawing.rotate(layer*1.9+sin(motion*0.7+layer)*0.32)
    drawing.globalAlpha=layer===0 ? 0.36 : 0.21
    for (let line=0;line<88;line++) {
      const depth=line/87
      const drift=depth*2.9 + motion + layer*2.1
      drawing.beginPath()
      for (let step=0;step<=144;step++) {
        const angle=step*PI/72
        const ripple=(0.075+energy*0.083)*sin(3*angle+drift) + 0.045*cos(2*angle-motion*1.5+depth*4) + 0.022*sin(angle*5-drift*1.4)
        const distance=radius*(0.94-0.075*depth+ripple)
        const horizontal=distance*cos(angle)
        const vertical=distance*(sin(angle)*(1-depth*.7) + depth*.34*sin(2*angle+motion+layer) + 0.26*depth*cos(motion+layer*2))
        drawing.lineTo(horizontal,vertical)
      }
      drawing.closePath()
      drawing.stroke()
    }
    drawing.restore()
  }
  }
  requestAnimationFrame(paint)
}
