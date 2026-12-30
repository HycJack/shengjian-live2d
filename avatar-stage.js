import {mouthShape, volume} from './audio.js'

const TAU = Math.PI * 2
const clamp = (value,min,max) => Math.min(max,Math.max(min,value))
const lerp = (from,to,amount) => from + (to - from) * amount
const ease = value => 1 - (1 - value) ** 3

const scenes = {
  moon:{
    label:'月汐',
    top:'#07131f', mid:'#15313c', bottom:'#284b4b',
    halo:'#e8fff0', haloGlow:'rgba(123,214,196,.36)', moon:'#d7f3e7',
    mountainFar:'#1a3b45', mountainNear:'#0c252e', mist:'rgba(174,228,213,.17)',
    particle:'#ffe4a7', accent:'#f3c882', ink:'#06131c'
  },
  dawn:{
    label:'桃岚',
    top:'#f6d9c7', mid:'#efb7ac', bottom:'#b97e87',
    halo:'#fff6df', haloGlow:'rgba(255,225,172,.52)', moon:'#fff1d2',
    mountainFar:'#c9929a', mountainNear:'#8c6579', mist:'rgba(255,245,230,.28)',
    particle:'#fff0b8', accent:'#dc8f76', ink:'#3b2d43'
  },
  ink:{
    label:'竹墨',
    top:'#d9dfd6', mid:'#aebdb2', bottom:'#516a64',
    halo:'#f4f1df', haloGlow:'rgba(229,243,211,.52)', moon:'#f9f4dd',
    mountainFar:'#7d9890', mountainNear:'#405d59', mist:'rgba(242,246,232,.3)',
    particle:'#fdf0b6', accent:'#96b891', ink:'#10211f'
  },
  ember:{
    label:'暮金',
    top:'#22192d', mid:'#4c2e45', bottom:'#7a403c',
    halo:'#ffe8c4', haloGlow:'rgba(247,176,103,.38)', moon:'#ffe0af',
    mountainFar:'#58374d', mountainNear:'#2e1e32', mist:'rgba(244,192,136,.18)',
    particle:'#ffd28e', accent:'#ffbe72', ink:'#160f20'
  }
}

const particles = Array.from({length:48},(_,index) => ({
  x:(index * 137.5 + 13) % 100 / 100,
  y:(index * 73.3 + 9) % 100 / 100,
  size:.9 + (index * 7 % 11) / 10 * 1.8,
  drift:(index % 2 ? 1 : -1) * (.3 + (index % 5) * .08),
  phase:index * .71,
  depth:.2 + (index % 7) / 9
}))

function gradient(context, x0, y0, x1, y1, stops) {
  const paint = context.createLinearGradient(x0,y0,x1,y1)
  for (const [offset,color] of stops) paint.addColorStop(offset,color)
  return paint
}

function path(context, commands) {
  context.beginPath()
  for (const command of commands) {
    const [kind,...points] = command
    if (kind === 'M') context.moveTo(...points)
    if (kind === 'L') context.lineTo(...points)
    if (kind === 'C') context.bezierCurveTo(...points)
    if (kind === 'Q') context.quadraticCurveTo(...points)
    if (kind === 'Z') context.closePath()
  }
}

function spark(context,x,y,size,alpha,color) {
  context.save()
  context.globalAlpha = alpha
  context.translate(x,y)
  context.rotate(Math.PI / 4)
  context.fillStyle = color
  context.fillRect(-size / 2,-size / 2,size,size)
  context.restore()
}

function drawHalo(context,w,h,time,phase,scene,audioLevel) {
  const cx = w * .5, cy = h * .4
  const radius = Math.min(w,h) * .285
  const glow = context.createRadialGradient(cx,cy,radius*.08,cx,cy,radius*1.65)
  glow.addColorStop(0,scene.halo)
  glow.addColorStop(.44,scene.haloGlow)
  glow.addColorStop(1,'rgba(0,0,0,0)')
  context.fillStyle = glow
  context.fillRect(0,0,w,h)
  context.save()
  context.globalAlpha = .88
  context.fillStyle = gradient(context,cx-radius,cy-radius,cx+radius,cy+radius,[[0,scene.moon],[1,scene.halo]])
  context.beginPath()
  context.arc(cx,cy,radius,0,TAU)
  context.fill()
  context.globalAlpha = .12
  context.strokeStyle = scene.ink
  context.lineWidth = radius * .018
  context.beginPath()
  context.arc(cx,cy,radius*.73,time*.03,time*.03+1.4)
  context.stroke()
  context.beginPath()
  context.arc(cx,cy,radius*.44,-time*.04,-time*.04+2.1)
  context.stroke()
  context.restore()

  context.save()
  context.translate(cx,cy)
  const listening = phase === 'listening'
  const thinking = phase === 'thinking'
  const speaking = phase === 'speaking'
  const spin = thinking ? time*.95 : time*.19
  for (let ring = 0; ring < 3; ring++) {
    context.save()
    context.rotate(spin * (ring % 2 ? -1 : 1) + ring * 1.8)
    context.strokeStyle = scene.accent
    context.lineCap = 'round'
    context.globalAlpha = thinking ? .58 : listening ? .42 : .24
    context.lineWidth = thinking ? 2.3 : 1.4
    const ringRadius = radius * (1.13 + ring*.115) + (speaking ? audioLevel * 7 : 0)
    context.setLineDash(thinking ? [4,15,22,11] : [1,18])
    context.beginPath()
    context.arc(0,0,ringRadius,ring*.64,ring*.64 + (thinking ? 2.6 : 1.7))
    context.stroke()
    context.restore()
  }
  if (listening) {
    const pulse = (time * .48) % 1
    context.globalAlpha = (1 - pulse) * .34
    context.strokeStyle = scene.halo
    context.lineWidth = 2
    context.beginPath()
    context.arc(0,0,radius * (1.02 + pulse*.36),0,TAU)
    context.stroke()
  }
  context.restore()
}

function drawLandscape(context,w,h,time,scene,key) {
  context.save()
  const horizon = h * .79
  context.fillStyle = scene.mountainFar
  path(context,[
    ['M',-20,horizon+20],['C',w*.09,horizon-h*.07,w*.18,horizon-h*.12,w*.28,horizon-h*.04],
    ['C',w*.39,horizon+h*.05,w*.49,horizon-h*.1,w*.61,horizon-h*.06],
    ['C',w*.74,horizon-h*.03,w*.84,horizon-h*.14,w+20,horizon-h*.02],
    ['L',w+20,h+10],['L',-20,h+10],['Z']
  ])
  context.fill()
  context.globalAlpha = .78
  context.fillStyle = scene.mountainNear
  path(context,[
    ['M',-30,h*.9],['C',w*.12,h*.77,w*.2,h*.95,w*.33,h*.84],
    ['C',w*.48,h*.72,w*.58,h*.9,w*.73,h*.82],
    ['C',w*.88,h*.74,w*.96,h*.87,w+20,h*.8],
    ['L',w+20,h+20],['L',-30,h+20],['Z']
  ])
  context.fill()
  context.globalAlpha = 1

  if (key === 'ink' || key === 'moon') {
    const stalks = key === 'ink' ? 5 : 2
    for (let index = 0; index < stalks; index++) {
      const x = w * (key === 'ink' ? .07 + index*.045 : .92 - index*.06)
      const base = h * 1.02
      const height = h * (.34 + (index%3)*.06)
      context.strokeStyle = scene.ink
      context.globalAlpha = .22 + index*.025
      context.lineWidth = key === 'ink' ? 7 : 3
      context.beginPath()
      context.moveTo(x,base)
      context.bezierCurveTo(x-12,base-height*.4,x+8,base-height*.7,x-6,base-height)
      context.stroke()
      if (key === 'ink') {
        for (let leaf = 0; leaf < 3; leaf++) {
          const y = base - height * (.45 + leaf*.17)
          context.save()
          context.translate(x,y)
          context.rotate((leaf%2 ? -1 : 1) * (.55 + Math.sin(time*.2+leaf)*.05))
          context.fillStyle = scene.ink
          context.globalAlpha = .19
          context.beginPath()
          context.ellipse(22,0,27,5,0,0,TAU)
          context.fill()
          context.restore()
        }
      }
    }
  }

  const mist = context.createLinearGradient(0,h*.7,0,h)
  mist.addColorStop(0,'rgba(255,255,255,0)')
  mist.addColorStop(.55,scene.mist)
  mist.addColorStop(1,'rgba(255,255,255,0)')
  context.fillStyle = mist
  context.fillRect(0,h*.7,w,h*.3)
  for (let band = 0; band < 4; band++) {
    const y = h * (.72 + band*.072) + Math.sin(time*.13+band)*3
    context.strokeStyle = scene.mist
    context.globalAlpha = .7 - band*.1
    context.lineWidth = 1.4
    context.beginPath()
    for (let step = 0; step <= 40; step++) {
      const x = step / 40 * w
      const wave = y + Math.sin(step*.32+time*.16+band)*6
      step ? context.lineTo(x,wave) : context.moveTo(x,wave)
    }
    context.stroke()
  }
  context.restore()
}

function drawParticles(context,w,h,time,scene,front = false) {
  const chosen = front ? particles.filter((_,index)=>index % 4 === 0) : particles.filter((_,index)=>index % 4 !== 0)
  for (const particle of chosen) {
    const x = (particle.x * w + Math.sin(time*.25+particle.phase)*18*particle.depth + w) % w
    const y = ((particle.y + Math.sin(time*.13+particle.phase)*.02) * h + h) % h
    const alpha = (.18 + .38 * (1 + Math.sin(time*.8+particle.phase)) / 2) * (front ? .85 : 1)
    if (particle.size > 2.1) spark(context,x,y,particle.size*1.8,alpha,scene.particle)
    else {
      context.save()
      context.globalAlpha = alpha
      context.fillStyle = scene.particle
      context.beginPath()
      context.arc(x,y,particle.size*.8,0,TAU)
      context.fill()
      context.restore()
    }
  }
}

function drawBackground(context,w,h,time,phase,scene,key) {
  context.fillStyle = gradient(context,0,0,w,h,[[0,scene.top],[.48,scene.mid],[1,scene.bottom]])
  context.fillRect(0,0,w,h)
  const vignette = context.createRadialGradient(w*.5,h*.4,Math.min(w,h)*.16,w*.5,h*.5,Math.max(w,h)*.78)
  vignette.addColorStop(0,'rgba(0,0,0,0)')
  vignette.addColorStop(1,'rgba(2,8,14,.35)')
  context.fillStyle = vignette
  context.fillRect(0,0,w,h)
  drawHalo(context,w,h,time,phase,scene,volume())
  drawLandscape(context,w,h,time,scene,key)
  drawParticles(context,w,h,time,scene,false)
}

function drawBackShawl(context,sway,breath,time) {
  context.save()
  context.translate(sway * 12,0)
  const paint = gradient(context,280,500,700,1020,[
    [0,'rgba(104,202,183,.05)'],[.35,'rgba(92,177,166,.32)'],[.68,'rgba(208,241,225,.22)'],[1,'rgba(255,210,148,.04)']
  ])
  context.fillStyle = paint
  path(context,[
    ['M',320,550],['C',220,665,170,790,128,955],
    ['C',215,910,236,914,300,846],['C',352,786,396,706,424,606],['Z']
  ])
  context.fill()
  path(context,[
    ['M',570,560],['C',660,650,730,800,790,1008],
    ['C',728,930,682,924,626,850],['C',568,778,520,690,486,602],['Z']
  ])
  context.fill()
  context.strokeStyle = 'rgba(230,250,232,.27)'
  context.lineWidth = 1.4
  context.beginPath()
  context.moveTo(292,586)
  context.bezierCurveTo(207,748,205+sway*29,860,146+sway*42,929+Math.sin(time*.7)*5)
  context.stroke()
  context.beginPath()
  context.moveTo(562,595)
  context.bezierCurveTo(640,738,696+sway*18,856,758+sway*25,980+Math.sin(time*.8+1)*5)
  context.stroke()
  context.restore()
}

function hairColor(context) {
  return gradient(context,320,80,590,720,[
    [0,'#0d1722'],[.28,'#10252f'],[.62,'#163d47'],[.84,'#24605f'],[1,'#3c8277']
  ])
}

function drawBackHair(context,sway,time) {
  context.save()
  context.translate(sway*8,Math.sin(time*.45)*1)
  context.fillStyle = hairColor(context)
  path(context,[
    ['M',444,64],['C',350,58,275,120,257,222],
    ['C',243,300,264,382,271,458],['C',279,542,243,611,231,686],
    ['C',282,672,337,616,356,548],['C',374,640,352,706,333,756],
    ['C',401,708,431,635,439,558],['C',457,643,483,707,519,744],
    ['C',554,676,566,600,564,532],['C',619,610,607,694,583,738],
    ['C',648,669,659,574,639,484],['C',628,430,640,317,617,215],
    ['C',592,116,518,58,444,64],['Z']
  ])
  context.fill()
  context.globalAlpha = .35
  context.strokeStyle = '#78afa3'
  context.lineWidth = 2
  for (let strand = 0; strand < 7; strand++) {
    const x = 285 + strand*44
    context.beginPath()
    context.moveTo(430 + strand*4,128)
    context.bezierCurveTo(x-22+sway*8,330,x+sway*20,540,x-8+sway*30,690+strand%3*14)
    context.stroke()
  }
  context.restore()
}

function drawRobe(context,sway,time) {
  const cloth = gradient(context,250,535,670,1110,[
    [0,'#1c5b5c'],[.26,'#123d46'],[.6,'#0b2935'],[1,'#071b28']
  ])
  const clothLight = gradient(context,300,570,530,1000,[
    [0,'#347e76'],[.38,'#1c5b5c'],[1,'#0d303c']
  ])
  context.fillStyle = cloth
  path(context,[
    ['M',450,548],['C',378,553,310,579,251,642],
    ['C',218,678,195,746,182,834],['C',174,902,168,1002,154,1124],
    ['L',746,1124],['C',728,1014,725,899,704,816],
    ['C',685,743,641,664,590,613],['C',548,571,497,551,450,548],['Z']
  ])
  context.fill()

  context.fillStyle = clothLight
  path(context,[
    ['M',421,568],['C',349,588,295,632,264,708],
    ['C',246,755,247,845,282,931],['C',313,1006,357,1059,410,1124],
    ['L',524,1124],['C',476,1038,439,935,426,827],
    ['C',415,737,414,643,421,568],['Z']
  ])
  context.fill()

  context.fillStyle = '#f0e4cb'
  path(context,[
    ['M',414,540],['L',450,629],['L',486,540],
    ['C',476,580,465,666,450,720],['C',434,664,424,580,414,540],['Z']
  ])
  context.fill()

  const inner = gradient(context,360,560,530,820,[[0,'#fff5df'],[.55,'#d9ceb7'],[1,'#8f897f']])
  context.fillStyle = inner
  path(context,[
    ['M',405,552],['C',397,619,413,695,450,731],
    ['C',485,695,504,618,493,552],['L',466,552],
    ['C',464,609,459,659,450,687],['C',439,658,432,607,432,552],['Z']
  ])
  context.fill()
  context.strokeStyle = 'rgba(122,101,72,.5)'
  context.lineWidth = 1.3
  context.beginPath()
  context.moveTo(435,564)
  context.bezierCurveTo(438,620,444,663,450,687)
  context.stroke()

  context.fillStyle = gradient(context,300,620,560,1080,[[0,'#31736d'],[.55,'#14434c'],[1,'#0a2c3a']])
  path(context,[
    ['M',393,558],['C',330,607,311,708,318,821],
    ['C',325,922,379,1002,392,1124],['L',460,1124],
    ['C',440,982,429,872,430,757],['C',431,663,414,598,393,558],['Z']
  ])
  context.fill()
  context.fillStyle = gradient(context,500,560,640,1070,[[0,'#20545b'],[.45,'#113b46'],[1,'#092634']])
  path(context,[
    ['M',511,558],['C',567,592,600,683,606,792],
    ['C',613,905,579,1005,570,1124],['L',493,1124],
    ['C',510,975,528,844,514,716],['C',508,650,504,598,511,558],['Z']
  ])
  context.fill()

  context.strokeStyle = gradient(context,240,600,620,1090,[[0,'#ffe4ac'],[.5,'#c8a56f'],[1,'#7c6b55']])
  context.lineWidth = 2.4
  context.globalAlpha = .8
  context.beginPath()
  context.moveTo(392,563)
  context.bezierCurveTo(332,621,322,721,333,825)
  context.bezierCurveTo(347,938,376,1030,392,1124)
  context.stroke()
  context.beginPath()
  context.moveTo(514,563)
  context.bezierCurveTo(571,606,593,709,595,812)
  context.bezierCurveTo(597,926,575,1020,568,1124)
  context.stroke()
  context.globalAlpha = 1

  context.strokeStyle = 'rgba(194,242,221,.23)'
  context.lineWidth = 1.4
  for (let fold = 0; fold < 5; fold++) {
    context.beginPath()
    context.moveTo(254 + fold*17,725 + fold*12)
    context.bezierCurveTo(226 + fold*11,854 + fold*7,233 + fold*15 + sway*10,963,219 + fold*23,1080)
    context.stroke()
    context.beginPath()
    context.moveTo(628 - fold*13,694 + fold*13)
    context.bezierCurveTo(668 - fold*8,833,647 - fold*13 + sway*7,971,671 - fold*18,1084)
    context.stroke()
  }

  context.save()
  context.globalAlpha = .58
  context.fillStyle = '#9bd5c5'
  for (let dot = 0; dot < 12; dot++) {
    const angle = dot * .5
    const x = 252 + dot*13 + Math.cos(angle)*9
    const y = 802 + Math.sin(angle)*46 + dot*16
    spark(context,x,y,3.2,.55,'#b5e4ce')
  }
  context.restore()

  context.fillStyle = '#e8d6ad'
  context.beginPath()
  context.ellipse(450,635,13,16,0,0,TAU)
  context.fill()
  context.fillStyle = gradient(context,438,619,463,653,[[0,'#acf2da'],[.55,'#2f9185'],[1,'#0d4450']])
  context.beginPath()
  context.ellipse(450,635,9.5,12.5,0,0,TAU)
  context.fill()
  context.strokeStyle = '#e8d6ad'
  context.lineWidth = 2.5
  context.beginPath()
  context.arc(450,635,17,Math.PI*.14,Math.PI*.86,true)
  context.stroke()

  const tasselX = 450 + Math.sin(time*1.1)*2 + sway*6
  context.strokeStyle = '#d9bd82'
  context.lineWidth = 1.8
  context.beginPath()
  context.moveTo(450,655)
  context.bezierCurveTo(446+tasselX*.02,680,tasselX,700,tasselX,720)
  context.stroke()
  context.fillStyle = '#53b6a2'
  context.beginPath()
  context.arc(tasselX,724,5,0,TAU)
  context.fill()
  context.strokeStyle = '#d9bd82'
  for (let thread = -2; thread <= 2; thread++) {
    context.beginPath()
    context.moveTo(tasselX+thread*2,729)
    context.lineTo(tasselX+thread*4+sway*4,770)
    context.stroke()
  }
}

function drawFace(context,gaze,expression,mouth,time) {
  const skin = gradient(context,354,210,552,500,[
    [0,'#ffeada'],[.5,'#f8d6c0'],[.82,'#eab8a0'],[1,'#d99d88']
  ])
  context.fillStyle = skin
  path(context,[
    ['M',354,300],['C',351,363,376,426,423,470],
    ['C',442,488,465,492,486,474],['C',529,433,552,376,548,300],
    ['C',544,237,516,197,451,197],['C',391,198,358,246,354,300],['Z']
  ])
  context.fill()

  context.fillStyle = gradient(context,354,300,385,500,[[0,'rgba(151,89,78,0)'],[1,'rgba(151,89,78,.2)']])
  path(context,[
    ['M',354,300],['C',351,363,376,426,423,470],
    ['C',431,479,442,485,449,491],['C',411,462,378,402,371,330],['Z']
  ])
  context.fill()

  context.save()
  context.globalAlpha = .32 * (1 + .15 * Math.sin(time*.9))
  const blush = context.createRadialGradient(383,410,2,383,410,30)
  blush.addColorStop(0,'#ef8b86');blush.addColorStop(1,'rgba(239,139,134,0)')
  context.fillStyle = blush
  context.fillRect(350,380,66,60)
  const blush2 = context.createRadialGradient(519,409,2,519,409,30)
  blush2.addColorStop(0,'#ef8b86');blush2.addColorStop(1,'rgba(239,139,134,0)')
  context.fillStyle = blush2
  context.fillRect(486,380,68,60)
  context.restore()

  const eyeOpen = expression.eyeOpen
  const blink = expression.blink
  const irisX = gaze.x * 7.5
  const irisY = gaze.y * 5.5 + expression.lookUp * -2.5
  drawEye(context,395,357,1,eyeOpen,blink,irisX,irisY)
  drawEye(context,506,357,-1,eyeOpen,blink,irisX,irisY)

  context.strokeStyle = '#5f443f'
  context.lineCap = 'round'
  context.lineWidth = 3.2
  context.globalAlpha = .86
  context.beginPath()
  context.moveTo(377,321 + expression.brow + (gaze.y<-.2 ? -2 : 0))
  context.quadraticCurveTo(395,312 + expression.brow,418,321 + expression.brow*.5)
  context.stroke()
  context.beginPath()
  context.moveTo(483,321 + expression.brow*.5)
  context.quadraticCurveTo(506,312 + expression.brow,525,322 + expression.brow)
  context.stroke()
  context.globalAlpha = 1

  context.strokeStyle = 'rgba(153,110,94,.5)'
  context.lineWidth = 1.8
  context.beginPath()
  context.moveTo(451,376)
  context.quadraticCurveTo(448,393,455,401)
  context.stroke()
  context.fillStyle = 'rgba(255,246,230,.55)'
  context.beginPath()
  context.ellipse(445,386,3.2,5.6,-.2,0,TAU)
  context.fill()

  drawMouth(context,451,445,mouth,expression)
}

function drawEye(context,cx,cy,side,open,blink,irisX,irisY) {
  const width = 32
  const height = 15 * Math.max(.08,open) * (1 - blink * .98)
  context.save()
  context.beginPath()
  context.moveTo(cx-width,cy+1)
  context.bezierCurveTo(cx-width*.5,cy-height*1.25,cx+width*.48,cy-height*1.35,cx+width,cy-2)
  context.bezierCurveTo(cx+width*.45,cy+height*1.25,cx-width*.45,cy+height*1.15,cx-width,cy+1)
  context.closePath()
  context.fillStyle = gradient(context,cx,cy-height,cx,cy+height,[[0,'#fff9ef'],[.62,'#f7e6db'],[1,'#e2b8ae']])
  context.fill()
  context.save()
  context.clip()
  const irisGradient = context.createLinearGradient(cx,cy-16,cx,cy+16)
  irisGradient.addColorStop(0,'#154d58')
  irisGradient.addColorStop(.42,'#2a8c89')
  irisGradient.addColorStop(.72,'#74cbb8')
  irisGradient.addColorStop(1,'#d89b5f')
  context.fillStyle = irisGradient
  context.beginPath()
  context.arc(cx+irisX*.34,cy+irisY*.34,15.3,0,TAU)
  context.fill()
  context.strokeStyle = '#0a2731'
  context.lineWidth = 2.4
  context.beginPath()
  context.arc(cx+irisX*.34,cy+irisY*.34,14,0,TAU)
  context.stroke()
  context.fillStyle = '#081820'
  context.beginPath()
  context.arc(cx+irisX*.45,cy+irisY*.45,6.8,0,TAU)
  context.fill()
  context.fillStyle = 'rgba(255,255,255,.94)'
  context.beginPath()
  context.arc(cx+irisX*.45-4.8,cy+irisY*.45-5.2,4.2,0,TAU)
  context.fill()
  context.fillStyle = 'rgba(255,241,202,.86)'
  context.beginPath()
  context.arc(cx+irisX*.45+5,cy+irisY*.45+4.4,2,0,TAU)
  context.fill()
  context.restore()

  context.strokeStyle = '#17232c'
  context.lineCap = 'round'
  context.lineWidth = 3.3
  context.beginPath()
  context.moveTo(cx-width,cy+1)
  context.bezierCurveTo(cx-width*.5,cy-height*1.25,cx+width*.48,cy-height*1.35,cx+width,cy-2)
  context.stroke()
  context.lineWidth = 2
  context.strokeStyle = 'rgba(56,47,46,.55)'
  context.beginPath()
  context.moveTo(cx-width*.72,cy+height*.78)
  context.quadraticCurveTo(cx,cy+height*1.08,cx+width*.72,cy+height*.48)
  context.stroke()
  context.strokeStyle = '#17232c'
  context.lineWidth = 2.4
  context.beginPath()
  context.moveTo(cx+side*width*.88,cy-1)
  context.lineTo(cx+side*(width+8),cy-7)
  context.stroke()
  context.restore()
}

function drawMouth(context,x,y,mouth,expression) {
  const open = clamp(mouth.open + expression.mouthOpen * .0,0,1)
  const wide = clamp(mouth.wide,0,1)
  const round = clamp(mouth.round,0,1)
  const smile = expression.smile
  const width = lerp(23,32,wide) * (1 - round*.24) + open*6
  const height = 4 + open*31 * (1 - wide*.22) * (1 + round*.12)
  context.save()
  context.translate(x,y)
  if (open < .045) {
    context.strokeStyle = gradient(context,-width,0,width,0,[[0,'#a44d4b'],[.5,'#7e3039'],[1,'#a44d4b']])
    context.lineWidth = 2.5
    context.lineCap = 'round'
    context.beginPath()
    context.moveTo(-width*.68,-1.5)
    context.quadraticCurveTo(0,smile*4+3,width*.68,-1.5-smile*1.4)
    context.stroke()
    context.strokeStyle = 'rgba(255,231,214,.55)'
    context.lineWidth = 1.2
    context.beginPath()
    context.moveTo(-width*.28,4.4)
    context.quadraticCurveTo(0,6.3,width*.28,4.4)
    context.stroke()
    context.restore()
    return
  }
  const upper = [[-width,-1],['C',-width*.55,-height*.72,width*.55,-height*.72,width,-1]]
  const lower = [['C',width*.54,height*.78,-width*.54,height*.78,-width,-1]]
  context.beginPath()
  context.moveTo(...upper[0])
  for (let index = 1; index < upper.length; index++) context.bezierCurveTo(...upper[index].slice(1))
  for (const command of lower) context.bezierCurveTo(...command.slice(1))
  context.closePath()
  const cavity = context.createRadialGradient(0,height*.1,1,0,height*.15,width)
  cavity.addColorStop(0,'#b54b55')
  cavity.addColorStop(.5,'#64252f')
  cavity.addColorStop(1,'#32141f')
  context.fillStyle = cavity
  context.fill()
  context.save()
  context.clip()
  context.fillStyle = 'rgba(255,238,224,.86)'
  context.beginPath()
  context.roundRect(-width*.7,-height*.58,width*1.4,Math.max(2.5,height*.25),2)
  context.fill()
  context.fillStyle = 'rgba(213,95,104,.78)'
  context.beginPath()
  context.ellipse(0,height*.44,width*.46,height*.3,0,0,TAU)
  context.fill()
  context.restore()
  context.strokeStyle = 'rgba(133,54,61,.9)'
  context.lineWidth = 2.2
  context.beginPath()
  context.moveTo(-width,-1)
  context.bezierCurveTo(-width*.56,-height*.74,width*.56,-height*.74,width,-1)
  context.stroke()
  context.fillStyle = 'rgba(255,221,207,.64)'
  context.beginPath()
  context.ellipse(0,height*.71,width*.25,2.3,0,0,TAU)
  context.fill()
  context.restore()
}

function drawFrontHair(context,sway,time) {
  const front = gradient(context,350,92,555,465,[
    [0,'#0f1d27'],[.28,'#12313b'],[.62,'#1e5157'],[.86,'#34766f'],[1,'#65a996']
  ])
  context.fillStyle = front
  path(context,[
    ['M',333,248],['C',337,157,381,91,452,78],
    ['C',531,75,579,146,581,235],
    ['C',565,211,548,190,525,178],
    ['C',496,208,462,234,424,251],
    ['C',440,215,444,187,448,162],
    ['C',412,202,374,232,333,248],['Z']
  ])
  context.fill()
  path(context,[
    ['M',397,122],['C',372,184,341,258,322,339],
    ['C',304,408,310+sway*5,471,305+sway*11,536],
    ['C',344+sway*14,500,366+sway*9,437,380,365],
    ['C',393,298,417,212,447,134],
    ['C',430,125,412,120,397,122],['Z']
  ])
  context.fill()
  path(context,[
    ['M',474,116],['C',521,185,539,274,549,362],
    ['C',555,433,580+sway*9,494,606+sway*15,559],
    ['C',619+sway*13,472,598+sway*6,385,581,302],
    ['C',565,225,535,154,474,116],['Z']
  ])
  context.fill()
  context.fillStyle = gradient(context,385,138,506,340,[
    [0,'#10232d'],[.5,'#1c4b53'],[1,'#2d6a68']
  ])
  path(context,[
    ['M',449,113],['C',410,164,385,232,383,291],
    ['C',393,257,413,224,444,193],['C',435,231,431,267,437,309],
    ['C',449,267,469,220,488,180],['C',465,155,457,133,449,113],['Z']
  ])
  context.fill()
  context.fillStyle = gradient(context,459,123,537,273,[
    [0,'#12303a'],[.48,'#23575a'],[1,'#40857b']
  ])
  path(context,[
    ['M',469,124],['C',511,158,537,206,557,267],
    ['C',523,233,492,212,464,199],['C',478,226,493,256,505,290],
    ['C',478,259,456,221,449,186],['C',460,164,469,143,469,124],['Z']
  ])
  context.fill()

  context.save()
  context.globalCompositeOperation = 'screen'
  context.strokeStyle = 'rgba(116,195,175,.38)'
  context.lineCap = 'round'
  context.lineWidth = 2.2
  for (let shine = 0; shine < 6; shine++) {
    const x = 371 + shine*34
    context.beginPath()
    context.moveTo(x,142 + shine*9)
    context.bezierCurveTo(x-18+sway*3,212,x-31+sway*6,282,x-21+sway*10,344+shine*7)
    context.stroke()
  }
  context.restore()

  context.fillStyle = 'rgba(10,21,30,.26)'
  path(context,[
    ['M',357,285],['C',389,270,422,256,449,231],
    ['C',478,256,516,275,548,286],['L',547,312],
    ['C',511,292,478,272,448,249],['C',416,275,387,295,360,309],['Z']
  ])
  context.fill()

  const ornamentSway = sway * 10 + Math.sin(time*1.2)*2
  context.save()
  context.translate(557,218)
  context.rotate(-.22)
  context.strokeStyle = gradient(context,-28,-30,28,34,[[0,'#fff1c2'],[.5,'#d9ad65'],[1,'#8f693f']])
  context.lineWidth = 4
  context.lineCap = 'round'
  context.beginPath()
  context.arc(0,0,24,Math.PI*.28,Math.PI*1.28)
  context.stroke()
  context.strokeStyle = '#f6d68f'
  context.lineWidth = 2
  context.beginPath()
  context.arc(0,0,29,Math.PI*.42,Math.PI*1.12)
  context.stroke()
  context.fillStyle = gradient(context,3,-8,19,10,[[0,'#c5fce5'],[.45,'#51bdab'],[1,'#1e6e6b']])
  context.beginPath()
  context.moveTo(14,-9)
  context.bezierCurveTo(27,-17,31,1,17,14)
  context.bezierCurveTo(8,5,7,-2,14,-9)
  context.fill()
  context.strokeStyle = '#f0d59c'
  context.lineWidth = 1.3
  context.beginPath()
  context.moveTo(10,24)
  context.quadraticCurveTo(8+ornamentSway*.5,48,10+ornamentSway,72)
  context.stroke()
  context.beginPath()
  context.moveTo(20,27)
  context.quadraticCurveTo(24+ornamentSway*.5,54,18+ornamentSway*1.1,84)
  context.stroke()
  context.fillStyle = '#fff3d7'
  context.beginPath()
  context.arc(10+ornamentSway,75,4.3,0,TAU)
  context.fill()
  context.beginPath()
  context.arc(18+ornamentSway*1.1,87,5.2,0,TAU)
  context.fill()
  spark(context,5,2,7,.95,'#fff5d8')
  context.restore()

  context.save()
  context.translate(552,365)
  context.strokeStyle = '#e5c27f'
  context.lineWidth = 2.4
  for (let ring = 0; ring < 3; ring++) {
    context.beginPath()
    context.arc(-ring*7,ring*4,11-ring*2,Math.PI*.55,Math.PI*1.52)
    context.stroke()
  }
  context.fillStyle = '#d1f5e4'
  context.beginPath()
  context.arc(4,12,4.2,0,TAU)
  context.fill()
  context.restore()
}

function drawCharacter(context,time,freeze,state) {
  const {breath,sway,gaze,expression,mouth,head,phase} = state
  context.save()
  drawBackShawl(context,sway,breath,time)
  drawBackHair(context,sway,time)
  context.save()
  context.translate(450,1080)
  context.scale(1 + breath*.003,1 + breath*.009)
  context.translate(-450,-1080)
  drawRobe(context,sway,time)
  context.restore()

  const headX = gaze.x * 6 + (phase === 'listening' ? -3 : 0)
  const headY = breath * -3 + Math.sin(time*.8)*1.2 + gaze.y * 3
  context.save()
  context.translate(450,530)
  context.rotate(head.angle + (phase === 'listening' ? -.025 : 0))
  context.translate(-450 + headX,-530 + headY)

  context.fillStyle = gradient(context,420,452,484,580,[[0,'#e8bca7'],[.5,'#f4d3bc'],[1,'#d9a08c']])
  path(context,[
    ['M',420,456],['C',421,492,419,526,409,566],
    ['C',435,584,471,584,491,565],['C',482,526,480,492,481,456],['Z']
  ])
  context.fill()
  context.fillStyle = 'rgba(125,75,72,.16)'
  path(context,[
    ['M',421,460],['C',431,505,438,535,445,578],
    ['C',452,557,457,507,460,466],['Z']
  ])
  context.fill()
  context.fillStyle = '#efc6b0'
  context.beginPath()
  context.ellipse(352,371,12,23,-.1,0,TAU)
  context.fill()
  context.beginPath()
  context.ellipse(550,369,11,22,.1,0,TAU)
  context.fill()
  context.strokeStyle = 'rgba(153,98,85,.45)'
  context.lineWidth = 2
  context.beginPath()
  context.arc(550,370,8,.3,2.45)
  context.stroke()
  drawFace(context,gaze,expression,mouth,time)
  drawFrontHair(context,sway,time)
  context.restore()

  context.save()
  context.globalCompositeOperation = 'screen'
  context.globalAlpha = .1 + .04 * Math.sin(time*.6)
  context.fillStyle = '#b9f1df'
  context.beginPath()
  context.ellipse(450,250,176,255,0,0,TAU)
  context.fill()
  context.restore()

  drawFrontRibbon(context,sway,time)
}

function drawFrontRibbon(context,sway,time) {
  context.save()
  context.globalAlpha = .72
  context.fillStyle = gradient(context,240,560,460,1100,[
    [0,'rgba(245,234,198,.55)'],[.32,'rgba(137,215,196,.34)'],[.75,'rgba(77,154,151,.28)'],[1,'rgba(37,91,99,.15)']
  ])
  path(context,[
    ['M',304,570],['C',256,673,272,779,346,851],
    ['C',306,791,302,704,350,620],['C',372,581,386,565,402,554],['Z']
  ])
  context.fill()
  context.strokeStyle = 'rgba(255,241,204,.48)'
  context.lineWidth = 1.6
  context.beginPath()
  context.moveTo(307,577)
  context.bezierCurveTo(266+sway*5,680,292+sway*10,774,350+sway*18,840)
  context.stroke()
  context.restore()
}

function initialExpression() {
  return {eyeOpen:.92, blink:0, brow:0, smile:.55, mouthOpen:0, lookUp:0}
}

export function createAvatarStage(canvas, stage, {onDrag} = {}) {
  const context = canvas.getContext('2d')
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let width = 1, height = 1, dpr = 1
  let phase = 'idle', sceneKey = 'moon'
  let previous = performance.now(), elapsed = 0
  let nextBlink = performance.now() + 2600, blinkStart = 0, blink = 0
  let speakingPulse = 0, interruptPulse = 0
  let breath = 0, mouth = {open:0,wide:0,round:0}, targetMouth = {open:0,wide:0,round:0}
  let expression = initialExpression()
  let pointer = {x:0,y:0,inside:false,lastAt:0}
  let gaze = {x:0,y:0}
  let head = {angle:0,velocity:0}
  let spring = {x:0,y:0,vx:0,vy:0}
  const drag = {offsetX:0,offsetY:0,targetX:0,targetY:0,pointer:null,startX:0,startY:0,originX:0,originY:0}
  let wiping = false

  function resize() {
    const box = canvas.getBoundingClientRect()
    width = Math.max(1,box.width)
    height = Math.max(1,box.height)
    dpr = Math.min(2,devicePixelRatio || 1)
    const pixelW = Math.round(width*dpr), pixelH = Math.round(height*dpr)
    if (canvas.width !== pixelW || canvas.height !== pixelH) {
      canvas.width = pixelW
      canvas.height = pixelH
    }
  }

  function pointerPosition(event) {
    const box = canvas.getBoundingClientRect()
    const x = (event.clientX - box.left) / box.width * 2 - 1
    const y = (event.clientY - box.top) / box.height * 2 - 1
    return {x:clamp(x,-1,1),y:clamp(y,-1,1)}
  }

  function updatePointer(event) {
    const point = pointerPosition(event)
    pointer.x = point.x
    pointer.y = point.y
    pointer.inside = true
    pointer.lastAt = performance.now()
  }

  canvas.addEventListener('pointermove',event => {
    updatePointer(event)
    if (drag.pointer === event.pointerId) {
      const dx = event.clientX - drag.startX
      const dy = event.clientY - drag.startY
      drag.targetX = clamp(drag.originX + dx,-width*.14,width*.14)
      drag.targetY = clamp(drag.originY + dy,-height*.1,height*.12)
      onDrag?.(drag.targetX,drag.targetY)
    }
  })
  canvas.addEventListener('pointerenter',updatePointer)
  canvas.addEventListener('pointerleave',() => {
    pointer.inside = false
    pointer.lastAt = performance.now()
  })
  canvas.addEventListener('pointerdown',event => {
    updatePointer(event)
    drag.pointer = event.pointerId
    drag.startX = event.clientX
    drag.startY = event.clientY
    drag.originX = drag.targetX
    drag.originY = drag.targetY
    canvas.setPointerCapture?.(event.pointerId)
    canvas.classList.add('dragging')
  })
  const releaseDrag = event => {
    if (drag.pointer !== event.pointerId) return
    drag.pointer = null
    canvas.classList.remove('dragging')
  }
  canvas.addEventListener('pointerup',releaseDrag)
  canvas.addEventListener('pointercancel',releaseDrag)
  canvas.addEventListener('dblclick',() => reset())
  canvas.addEventListener('keydown',event => {
    if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home'].includes(event.key)) return
    event.preventDefault()
    if (event.key === 'Home') return reset()
    if (event.key === 'ArrowLeft') drag.targetX = clamp(drag.targetX - 18,-width*.14,width*.14)
    if (event.key === 'ArrowRight') drag.targetX = clamp(drag.targetX + 18,-width*.14,width*.14)
    if (event.key === 'ArrowUp') drag.targetY = clamp(drag.targetY - 16,-height*.1,height*.1)
    if (event.key === 'ArrowDown') drag.targetY = clamp(drag.targetY + 16,-height*.1,height*.1)
  })

  function reset() {
    drag.targetX = 0
    drag.targetY = 0
    pointer.inside = false
    onDrag?.(0,0)
    spring.vx += 24
    spring.vy += 14
  }

  function setPhase(next) {
    if (phase === next) return
    phase = next
    if (next === 'interrupted') interruptPulse = 1
    if (next === 'speaking') speakingPulse = 0
    if (next === 'idle') {
      pointer.inside = false
      nextBlink = performance.now() + 1800
    }
  }

  function setScene(next) {
    if (scenes[next]) sceneKey = next
  }

  function getState() {
    return {phase,scene:sceneKey,drag:{x:drag.targetX,y:drag.targetY},gaze:{...gaze},mouth:{...mouth}}
  }

  function loop(now) {
    requestAnimationFrame(loop)
    if (document.hidden) return
    const dt = Math.min(.05,Math.max(.001,(now - previous) / 1000))
    previous = now
    elapsed += dt
    resize()
    if (!width || !height) return

    const motion = reduced.matches ? .25 : 1
    breath += dt * TAU / 4.6
    const breathWave = Math.sin(breath)

    if (now >= nextBlink && !blinkStart) {
      blinkStart = now
      nextBlink = now + 2300 + Math.random()*3400
    }
    if (blinkStart) {
      const progress = (now - blinkStart) / 180
      blink = progress >= 1 ? 0 : progress < .42 ? progress/.42 : 1-(progress-.42)/.58
      if (progress >= 1) blinkStart = 0
    }

    const silence = pointer.inside ? 0 : 1
    if (!pointer.inside && now - pointer.lastAt > 3600) pointer.x = pointer.y = 0
    const targetGazeX = pointer.x * (phase === 'listening' ? 1 : .9) + (phase === 'thinking' ? -.26 : 0)
    const targetGazeY = pointer.y * .8 + (phase === 'thinking' ? -.32 : 0) + (phase === 'listening' ? -.06 : 0)
    gaze.x = lerp(gaze.x,targetGazeX,1-Math.exp(-dt*4.6))
    gaze.y = lerp(gaze.y,targetGazeY,1-Math.exp(-dt*4.2))

    const dragX = lerp(drag.offsetX,drag.targetX,1-Math.exp(-dt*14))
    const dragY = lerp(drag.offsetY,drag.targetY,1-Math.exp(-dt*14))
    const dragVelocityX = (dragX - drag.offsetX) / dt
    drag.offsetX = dragX
    drag.offsetY = dragY

    const targetAngle = gaze.x * .045 + (phase === 'thinking' ? -.018 : phase === 'listening' ? -.02 : 0)
    const targetSpringX = clamp(-gaze.x*.55 - (drag.pointer === null ? 0 : dragVelocityX*.006),-.95,.95)
    const targetSpringY = clamp(-breathWave*.16 - gaze.y*.15, -.6,.6)
    const k = 42, damping = 8
    spring.vx += (targetSpringX - spring.x) * k * dt - spring.vx * damping * dt
    spring.vy += (targetSpringY - spring.y) * k * dt - spring.vy * damping * dt
    spring.x += spring.vx * dt
    spring.y += spring.vy * dt
    spring.x = clamp(spring.x,-1.05,1.05)
    spring.y = clamp(spring.y,-.65,.65)
    head.velocity += (targetAngle - head.angle) * 70 * dt - head.velocity * 11 * dt
    head.angle += head.velocity * dt

    const rawMouth = phase === 'speaking' ? mouthShape() : {open:0,wide:0,round:0}
    targetMouth.open = rawMouth.open
    targetMouth.wide = rawMouth.wide
    targetMouth.round = rawMouth.round
    const closing = targetMouth.open < mouth.open
    const rate = targetMouth.open > mouth.open ? 24 : closing ? 19 : 15
    mouth.open = lerp(mouth.open,targetMouth.open,1-Math.exp(-dt*rate))
    mouth.wide = lerp(mouth.wide,targetMouth.wide,1-Math.exp(-dt*14))
    mouth.round = lerp(mouth.round,targetMouth.round,1-Math.exp(-dt*14))
    if (Math.abs(mouth.open) < .002) mouth.open = 0

    if (phase === 'speaking') speakingPulse = lerp(speakingPulse,clamp(volume()*1.1 + mouth.open*.35,0,1),1-Math.exp(-dt*12))
    interruptPulse *= Math.exp(-dt*4.5)

    const targets = {
      idle:{eyeOpen:.92,brow:0,smile:.55,lookUp:0},
      loading:{eyeOpen:.85,brow:.5,smile:.2,lookUp:0},
      resume:{eyeOpen:.85,brow:.2,smile:.35,lookUp:0},
      listening:{eyeOpen:1.03,brow:-1.2,smile:.25,lookUp:0},
      thinking:{eyeOpen:.7,brow:-1.5,smile:.08,lookUp:1},
      writing:{eyeOpen:.86,brow:.3,smile:.16,lookUp:0},
      speaking:{eyeOpen:.98,brow:.6,smile:.25,lookUp:0},
      interrupted:{eyeOpen:1.17,brow:1.6,smile:.08,lookUp:0}
    }[phase] || {eyeOpen:.92,brow:0,smile:.5,lookUp:0}
    const eyeRate = phase === 'thinking' ? 5.5 : phase === 'interrupted' ? 11 : 4.8
    expression.eyeOpen = lerp(expression.eyeOpen,targets.eyeOpen,1-Math.exp(-dt*eyeRate))
    expression.brow = lerp(expression.brow,targets.brow,1-Math.exp(-dt*4))
    expression.smile = lerp(expression.smile,targets.smile,1-Math.exp(-dt*3.4))
    expression.lookUp = lerp(expression.lookUp,targets.lookUp,1-Math.exp(-dt*4.6))
    expression.blink = blink

    context.setTransform(dpr,0,0,dpr,0,0)
    context.clearRect(0,0,width,height)
    const scene = scenes[sceneKey]
    drawBackground(context,width,height,elapsed,phase,scene,sceneKey)

    const scale = Math.min(width/900,height/1120) * .985
    const charW = 900 * scale, charH = 1120 * scale
    const baseX = (width - charW) / 2
    const baseY = (height - charH) / 2 - height*.015
    context.save()
    context.translate(baseX + charW/2 + drag.offsetX,baseY + charH/2 + drag.offsetY)
    context.scale(scale,scale)
    context.translate(-450,-560)
    drawCharacter(context,elapsed,false,{
      breath:breathWave * motion,
      sway:spring.x * motion,
      gaze,
      expression,
      mouth,
      head,
      phase:interruptPulse>.4 ? 'interrupted' : phase
    })
    context.restore()

    drawParticles(context,width,height,elapsed,scene,true)
    if (phase === 'speaking' && speakingPulse > .02) {
      const cx = width/2, cy = height*.42
      const aura = context.createRadialGradient(cx,cy,10,cx,cy,Math.min(width,height)*.38)
      aura.addColorStop(0,'rgba(255,246,214,0)')
      aura.addColorStop(.55,`rgba(173,236,213,${.06*speakingPulse})`)
      aura.addColorStop(1,'rgba(173,236,213,0)')
      context.fillStyle = aura
      context.fillRect(0,0,width,height)
    }
  }

  const resizeObserver = new ResizeObserver(resize)
  resizeObserver.observe(canvas)
  requestAnimationFrame(loop)
  return {setPhase,setScene,reset,getState,resize,scenes}
}
