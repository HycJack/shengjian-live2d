import * as audio from './audio.js'

export const LIVE2D_MODELS = [
  {id:'hiyori',label:'日和 · Hiyori（半身）',url:new URL('./live2d/models/Hiyori/Hiyori.model3.json', import.meta.url).href,core:'Cubism 4'},
  {id:'kei',label:'Kei · kei_vowels_pro（口型近景）',url:new URL('./live2d/models/kei_vowels_pro/kei_vowels_pro.speech.model3.json', import.meta.url).href,core:'Cubism 4'},
  {id:'nova',label:'Nova - F（上游缺 3 张贴图，暂不可用）',disabled:true}
]

const FALLBACK_MODEL = {
  hiyori:{anchorY:0.2,centerY:0.455,visible:0.385,fitHeight:false},
  kei:{anchorY:0.5,centerY:0.37,visible:0.66,fitHeight:true}
}

const PHASES = {
  idle:{eye:1,brow:0,smile:0.14,cheek:0.1,gazeX:0,gazeY:0,tilt:0,headY:0,bob:0.2},
  loading:{eye:0.95,brow:0.08,smile:0.08,cheek:0.05,gazeX:-0.15,gazeY:0.2,tilt:-2,headY:1,bob:0},
  listening:{eye:1.06,brow:0.24,smile:0.2,cheek:0.16,gazeX:0.06,gazeY:0.02,tilt:2.4,headY:2,bob:0},
  thinking:{eye:0.9,brow:-0.14,smile:0.02,cheek:0.05,gazeX:0.38,gazeY:0.34,tilt:-4.2,headY:2.4,bob:0},
  writing:{eye:0.96,brow:0.04,smile:0.1,cheek:0.06,gazeX:0.22,gazeY:0.24,tilt:2.2,headY:1.4,bob:0},
  speaking:{eye:1.02,brow:0.16,smile:0.4,cheek:0.28,gazeX:0,gazeY:0,tilt:0,headY:0,bob:1},
  resume:{eye:1,brow:0.05,smile:0.16,cheek:0.1,gazeX:0,gazeY:0,tilt:0,headY:0.5,bob:0},
  interrupted:{eye:1.12,brow:0.42,smile:0.04,cheek:0.12,gazeX:-0.08,gazeY:0.16,tilt:0,headY:2,bob:0}
}

const clamp = (value,min,max) => Math.max(min,Math.min(max,value))
const approach = (current,target,rate,seconds) => current + (target-current) * (1 - Math.exp(-rate * seconds))

export function createLive2DStage(canvas, stageElement, {onFallback,onModelChange} = {}) {
  const fx = document.createElement('canvas')
  fx.className = 'scene-fx'
  fx.setAttribute('aria-hidden','true')
  stageElement.insertBefore(fx,canvas)
  const fxContext = fx.getContext('2d')

  let app, model, modelId = 'hiyori', loaded = false, everLoaded = false, failed = null, loadToken = 0
  let width = 1, height = 1, dpr = 1
  let scene = 'moon', phase = 'idle', phaseAt = performance.now()
  let lastFrame = performance.now(), sceneFrame = 0
  const pointer = {x:0,y:0,active:false,at:0,inside:false}
  const look = {x:0,y:0}
  const drag = {active:false,x:0,y:0,targetX:0,targetY:0,vx:0,vy:0,lastX:0,lastY:0,lastAt:0,startX:0,startY:0,originX:0,originY:0,pointerId:null,reset:false}
  const angles = {x:0,y:0,z:0,bodyX:0,bodyY:0}
  const mouth = {open:0,form:0,a:0,i:0,u:0,e:0,o:0,energy:0}
  let paramIds = new Set()
  let lastParams = {}
  let stageStatus
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

  function setStatus(text, kind = '') {
    if (!stageStatus) {
      stageStatus = document.createElement('div')
      stageStatus.className = 'stage-status'
      stageStatus.setAttribute('role','status')
      stageElement.append(stageStatus)
    }
    stageStatus.hidden = !text
    stageStatus.textContent = text || ''
    stageStatus.dataset.kind = kind
  }

  function applyScene() {
    stageElement.dataset.scene = scene
  }

  const particles = Array.from({length:42},(_,index) => {
    const seed = (index + 1) * 9301 % 233280 / 233280
    const seed2 = (index * 49297 + 1299) % 233280 / 233280
    return {x:seed,y:seed2,r:0.3 + seed*1.1,speed:0.02 + seed2*0.06,phase:seed*Math.PI*2,drift:(seed2-0.5)*0.045,size:0.3 + seed*0.7}
  })

  function drawScene(now) {
    if (!fxContext) return
    const seconds = reducedMotion.matches ? 0 : now / 1000
    const g = fxContext
    g.setTransform(dpr,0,0,dpr,0,0)
    g.clearRect(0,0,width,height)
    if (scene === 'moon') {
      const glow = g.createRadialGradient(width*0.71,height*0.24,4,width*0.71,height*0.24,Math.min(width,height)*0.32)
      glow.addColorStop(0,'rgba(230,244,228,.62)')
      glow.addColorStop(0.32,'rgba(182,224,208,.24)')
      glow.addColorStop(1,'rgba(12,34,48,0)')
      g.fillStyle = glow
      g.fillRect(0,0,width,height)
      g.beginPath()
      g.fillStyle = 'rgba(244,238,208,.88)'
      g.arc(width*0.71,height*0.24,Math.min(width,height)*0.086,0,Math.PI*2)
      g.fill()
      g.fillStyle = 'rgba(198,232,219,.09)'
      g.beginPath()
      g.ellipse(width*0.5,height*0.94,width*0.6,height*0.055,0,0,Math.PI*2)
      g.fill()
      for (const dot of particles) {
        const y = ((dot.y + seconds*dot.speed*0.07) % 1) * height*0.75
        const x = ((dot.x + Math.sin(seconds*0.5+dot.phase)*dot.drift + 1) % 1) * width
        g.fillStyle = `rgba(214,239,230,${0.14 + dot.r*0.2})`
        g.beginPath()
        g.arc(x,y,dot.size*0.7,0,Math.PI*2)
        g.fill()
      }
    } else if (scene === 'dawn') {
      const glow = g.createRadialGradient(width*0.22,height*0.26,2,width*0.22,height*0.26,Math.min(width,height)*0.44)
      glow.addColorStop(0,'rgba(255,226,193,.78)')
      glow.addColorStop(0.4,'rgba(255,166,134,.26)')
      glow.addColorStop(1,'rgba(68,49,87,0)')
      g.fillStyle = glow
      g.fillRect(0,0,width,height)
      for (const dot of particles) {
        const progress = (dot.y + seconds*dot.speed*0.11) % 1
        const x = ((dot.x + Math.sin(seconds*0.7+dot.phase)*0.06) % 1) * width
        const y = progress * height
        g.save()
        g.translate(x,y)
        g.rotate(seconds*0.35 + dot.phase)
        g.fillStyle = `rgba(255,224,216,${0.18 + dot.r*0.22})`
        g.beginPath()
        g.ellipse(0,0,dot.size*2.5,dot.size*0.9,0,0,Math.PI*2)
        g.fill()
        g.restore()
      }
    } else if (scene === 'ink') {
      g.fillStyle = 'rgba(211,235,219,.06)'
      for (let i=0;i<4;i++) {
        const y = height*(0.18+i*0.19) + Math.sin(seconds*0.25+i)*7
        g.beginPath()
        g.ellipse(width*(0.2+i*0.18),y,width*0.45,height*0.05,0,0,Math.PI*2)
        g.fill()
      }
      g.fillStyle = 'rgba(14,39,36,.55)'
      for (const side of [0.07,0.92]) {
        const sway = Math.sin(seconds*0.45 + side*4)*3
        g.fillRect(width*side-4,height*0.05,7,height*0.92)
        for (let i=0;i<3;i++) {
          g.fillRect(width*side+sway*i*0.6,height*(0.18+i*0.24),5,2)
        }
      }
      for (const dot of particles) {
        const y = ((dot.y + seconds*dot.speed*0.05) % 1) * height
        const x = ((dot.x + Math.sin(seconds*0.3+dot.phase)*0.04 + 1) % 1) * width
        g.fillStyle = `rgba(190,223,203,${0.08 + dot.r*0.12})`
        g.beginPath()
        g.arc(x,y,dot.size,0,Math.PI*2)
        g.fill()
      }
    } else {
      const glow = g.createRadialGradient(width*0.68,height*0.6,4,width*0.68,height*0.6,Math.min(width,height)*0.55)
      glow.addColorStop(0,'rgba(255,184,112,.5)')
      glow.addColorStop(0.45,'rgba(238,109,80,.16)')
      glow.addColorStop(1,'rgba(38,24,45,0)')
      g.fillStyle = glow
      g.fillRect(0,0,width,height)
      g.fillStyle = 'rgba(255,205,145,.28)'
      g.beginPath()
      g.ellipse(width*0.5,height*0.86,width*0.62,height*0.17,0,0,Math.PI*2)
      g.fill()
      for (const dot of particles) {
        const y = height*0.86 - ((dot.y + seconds*dot.speed*0.16) % 1) * height*0.8
        const x = ((dot.x + Math.sin(seconds*0.8+dot.phase)*dot.drift*1.6 + 1) % 1) * width
        g.fillStyle = `rgba(255,214,152,${0.22 + dot.r*0.28})`
        g.beginPath()
        g.arc(x,y,dot.size*0.9,0,Math.PI*2)
        g.fill()
      }
    }
    if (!reducedMotion.matches) {
      g.fillStyle = 'rgba(3,15,22,.2)'
      g.fillRect(0,0,width,height)
    }
  }

  function modelExists(id) {
    return paramIds.has(id)
  }

  function applyParameters(target) {
    const now = performance.now()
    const seconds = clamp((now - lastFrame) / 1000,0.001,0.08)
    lastFrame = now
    const core = target.internalModel?.coreModel
    if (!core) return
    const shape = audio.mouthShape()
    const tuning = PHASES[phase] || PHASES.idle
    const sincePhase = now - phaseAt
    const interrupt = phase === 'interrupted' ? Math.exp(-sincePhase / 420) : 0
    const speaking = phase === 'speaking' || (shape.energy || 0) > 0.02
    const opening = shape.open || 0
    mouth.open = approach(mouth.open,opening,opening > mouth.open ? 24 : 38,seconds)
    if (mouth.open < 0.006) mouth.open = 0
    mouth.energy = approach(mouth.energy,shape.energy || 0,opening > 0.03 ? 22 : 30,seconds)
    mouth.a = approach(mouth.a,shape.a || 0,shape.a > mouth.a ? 20 : 30,seconds)
    mouth.i = approach(mouth.i,shape.i || 0,shape.i > mouth.i ? 20 : 30,seconds)
    mouth.u = approach(mouth.u,shape.u || 0,shape.u > mouth.u ? 20 : 30,seconds)
    mouth.e = approach(mouth.e,shape.e || 0,shape.e > mouth.e ? 20 : 30,seconds)
    mouth.o = approach(mouth.o,shape.o || 0,shape.o > mouth.o ? 20 : 30,seconds)
    const formTarget = clamp((shape.wide || 0) * 0.9 - (shape.round || 0) * 0.5, -0.75, 0.9)
    mouth.form = approach(mouth.form,formTarget,22,seconds)

    const set = (id,value) => {
      if (!modelExists(id)) return
      core.setParameterValueById(id,value)
      lastParams[id] = Number(value.toFixed(4))
    }
    const add = (id,value) => {
      if (!modelExists(id)) return
      const current = core.getParameterValueById(id) || 0
      const next = current + value
      core.setParameterValueById(id,next)
      lastParams[id] = Number(next.toFixed(4))
    }

    set('ParamMouthOpenY',clamp(mouth.open,0,1))
    if (modelExists('ParamA')) {
      set('ParamA',clamp(mouth.a,0,1))
      set('ParamI',clamp(mouth.i,0,1))
      set('ParamU',clamp(mouth.u,0,1))
      set('ParamE',clamp(mouth.e,0,1))
      set('ParamO',clamp(mouth.o,0,1))
    }
    if (modelExists('ParamMouthForm')) {
      set('ParamMouthForm',clamp(mouth.form + tuning.smile * 0.35,-1,1))
    }

    if (modelExists('ParamEyeLOpen') && modelExists('ParamEyeROpen')) {
      const left = core.getParameterValueById('ParamEyeLOpen') || 0
      const right = core.getParameterValueById('ParamEyeROpen') || 0
      const openFactor = tuning.eye + interrupt * 0.1
      set('ParamEyeLOpen',clamp(left * openFactor,0,1))
      set('ParamEyeROpen',clamp(right * openFactor,0,1))
    }
    if (modelExists('ParamEyeLSmile')) {
      add('ParamEyeLSmile',tuning.smile)
      add('ParamEyeRSmile',tuning.smile)
    }
    if (modelExists('ParamBrowLY')) {
      add('ParamBrowLY',tuning.brow + interrupt * 0.35)
      add('ParamBrowRY',tuning.brow + interrupt * 0.35)
    }
    if (modelExists('ParamBrowLForm')) {
      add('ParamBrowLForm',phase === 'thinking' || phase === 'writing' ? -0.12 : 0)
      add('ParamBrowRForm',phase === 'thinking' || phase === 'writing' ? -0.12 : 0)
    }
    if (modelExists('ParamCheek')) set('ParamCheek',clamp(tuning.cheek + (speaking ? mouth.energy * 0.18 : 0),0,1))

    const gazeSweep = reducedMotion.matches ? 0 : Math.sin(now / 2600) * 0.045
    const gaze = {
      x: clamp(tuning.gazeX + look.x * 0.72 + gazeSweep, -1, 1),
      y: clamp(tuning.gazeY - look.y * 0.6, -1, 1)
    }
    if (modelExists('ParamEyeBallX')) add('ParamEyeBallX',gaze.x * 0.42 + interrupt * 0.12)
    if (modelExists('ParamEyeBallY')) add('ParamEyeBallY',gaze.y * 0.34 + interrupt * 0.14)
    try { target.focus(gaze.x * 0.86, -gaze.y * 0.86) } catch {}

    const speedX = drag.active ? drag.vx : 0
    const speedY = drag.active ? drag.vy : 0
    const talk = speaking ? mouth.open : 0
    const idleSway = reducedMotion.matches ? 0 : Math.sin(now / 2450) * 1.1
    const talkBob = reducedMotion.matches ? 0 : talk * Math.sin(now / 170) * 3.4 + mouth.energy * Math.sin(now / 360) * 1.4
    const kick = reducedMotion.matches ? 0 : interrupt * Math.sin(sincePhase / 46) * 4.5
    const targetX = look.x * 16 + tuning.gazeX * 3 + idleSway + clamp(speedX * 0.55,-8,8) + kick
    const targetY = timingHeadY(tuning,interrupt) - look.y * 11 + talkBob + clamp(speedY * 0.35,-5,5)
    const targetZ = look.x * 5.4 + tuning.tilt + clamp(speedX * 0.35,-6,6) + kick * 0.6 + talk * Math.sin(now / 210 + 1) * 2.2
    angles.x = approach(angles.x,targetX,7,seconds)
    angles.y = approach(angles.y,targetY,7,seconds)
    angles.z = approach(angles.z,targetZ,8,seconds)
    angles.bodyX = approach(angles.bodyX,look.x * 5.4 + clamp(speedX * 0.22,-4,4),5.2,seconds)
    angles.bodyY = approach(angles.bodyY,clamp(speedY * 0.14,-3,3),5,seconds)

    add('ParamAngleX',angles.x)
    add('ParamAngleY',angles.y)
    add('ParamAngleZ',angles.z)
    add('ParamBodyAngleX',angles.bodyX)
    add('ParamBodyAngleY',angles.bodyY)
    add('ParamBodyAngleZ',angles.z * 0.25)
  }

  function timingHeadY(tuning,interrupt) {
    return tuning.headY + (tuning.bob && phase === 'speaking' ? mouth.energy * 1.8 : 0) + interrupt * 2
  }

  function layoutModel() {
    if (!model) return
    const definition = FALLBACK_MODEL[modelId]
    if (!definition) return
    const originalWidth = Math.max(1, model.internalModel?.originalWidth || model.internalModel?.width || 1)
    const originalHeight = Math.max(1, model.internalModel?.originalHeight || model.internalModel?.height || 1)
    let scale
    if (modelId === 'kei') {
      const heightFraction = height < 430 ? 0.68 : 0.72
      scale = Math.min(width / originalWidth * 0.94,height / originalHeight * heightFraction)
    } else {
      const visible = height < 430 ? 0.365 : definition.visible
      scale = Math.max(height / (originalHeight * visible),width / originalWidth * 0.74)
    }
    model.scale.set(scale)
    model.anchor.set(0.5,definition.anchorY)
    model.x = width / 2 + drag.x
    model.y = height * definition.centerY + drag.y
  }

  function measure() {
    const rect = stageElement.getBoundingClientRect()
    width = Math.max(1,rect.width)
    height = Math.max(1,rect.height)
    dpr = Math.min(2,window.devicePixelRatio || 1)
    fx.width = Math.round(width * dpr)
    fx.height = Math.round(height * dpr)
    fx.style.width = width + 'px'
    fx.style.height = height + 'px'
    if (app?.renderer) app.renderer.resize(width,height)
    layoutModel()
    drawScene(performance.now())
  }

  function updatePointerFromEvent(event) {
    const rect = stageElement.getBoundingClientRect()
    const x = (event.clientX - rect.left) / Math.max(1,rect.width)
    const y = (event.clientY - rect.top) / Math.max(1,rect.height)
    pointer.x = clamp((x - 0.5) * 2.1,-1,1)
    pointer.y = clamp((y - 0.44) * 2.1,-1,1)
    pointer.active = true
    pointer.inside = true
    pointer.at = performance.now()
  }

  function onPointerDown(event) {
    if (event.button !== undefined && event.button !== 0) return
    if (event.target !== canvas) return
    updatePointerFromEvent(event)
    drag.active = true
    drag.reset = false
    drag.pointerId = event.pointerId
    drag.startX = event.clientX
    drag.startY = event.clientY
    drag.originX = drag.x
    drag.originY = drag.y
    drag.lastX = event.clientX
    drag.lastY = event.clientY
    drag.lastAt = performance.now()
    drag.vx = drag.vy = 0
    canvas.classList.add('dragging')
    try { canvas.setPointerCapture(event.pointerId) } catch {}
  }

  function onPointerMove(event) {
    updatePointerFromEvent(event)
    if (!drag.active || event.pointerId !== drag.pointerId) return
    const now = performance.now()
    const dt = Math.max(8,now - drag.lastAt)
    const nextX = clamp(drag.originX + event.clientX - drag.startX,-width * 0.36,width * 0.36)
    const nextY = clamp(drag.originY + event.clientY - drag.startY,-height * 0.24,height * 0.24)
    drag.vx = clamp((nextX - drag.x) / dt * 16.7,-18,18)
    drag.vy = clamp((nextY - drag.y) / dt * 16.7,-18,18)
    drag.x = nextX
    drag.y = nextY
    drag.lastX = event.clientX
    drag.lastY = event.clientY
    drag.lastAt = now
  }

  function endDrag(event) {
    if (!drag.active) return
    drag.active = false
    drag.pointerId = null
    canvas.classList.remove('dragging')
    try { canvas.releasePointerCapture(event.pointerId) } catch {}
  }

  canvas.addEventListener('pointerdown',onPointerDown)
  canvas.addEventListener('pointermove',onPointerMove)
  canvas.addEventListener('pointerup',endDrag)
  canvas.addEventListener('pointercancel',endDrag)
  canvas.addEventListener('pointerleave',() => {
    if (!drag.active) {
      pointer.inside = false
      pointer.at = performance.now()
    }
  })
  canvas.addEventListener('dblclick',() => reset())
  canvas.addEventListener('keydown',event => {
    const step = event.shiftKey ? 6 : 18
    let handled = true
    if (event.key === 'Home' || event.key === '0') {
      reset()
      event.preventDefault()
      return
    }
    if (event.key === 'ArrowLeft') drag.x = clamp(drag.x - step,-width * 0.36,width * 0.36)
    else if (event.key === 'ArrowRight') drag.x = clamp(drag.x + step,-width * 0.36,width * 0.36)
    else if (event.key === 'ArrowUp') drag.y = clamp(drag.y - step,-height * 0.24,height * 0.24)
    else if (event.key === 'ArrowDown') drag.y = clamp(drag.y + step,-height * 0.24,height * 0.24)
    else handled = false
    if (handled) {
      event.preventDefault()
      drag.reset = false
      drag.targetX = drag.x
      drag.targetY = drag.y
    }
  })

  function reset() {
    drag.targetX = 0
    drag.targetY = 0
    drag.reset = true
    drag.vx = drag.vy = 0
  }

  function tick() {
    const now = performance.now()
    const seconds = clamp(app.ticker.deltaMS / 1000,0.001,0.08)
    if (!drag.active) {
      if (drag.reset) {
        drag.x = approach(drag.x,drag.targetX,13,seconds)
        drag.y = approach(drag.y,drag.targetY,13,seconds)
        drag.vx = approach(drag.vx,0,9,seconds)
        drag.vy = approach(drag.vy,0,9,seconds)
        if (Math.abs(drag.x) < 0.25 && Math.abs(drag.y) < 0.25) {
          drag.x = drag.y = drag.vx = drag.vy = 0
          drag.reset = false
        }
      } else {
        drag.x = clamp(drag.x + drag.vx * seconds * 24,-width * 0.36,width * 0.36)
        drag.y = clamp(drag.y + drag.vy * seconds * 24,-height * 0.24,height * 0.24)
        drag.vx = approach(drag.vx,0,7,seconds)
        drag.vy = approach(drag.vy,0,7,seconds)
        if (Math.abs(drag.vx) < 0.01) drag.vx = 0
        if (Math.abs(drag.vy) < 0.01) drag.vy = 0
      }
    }
    const idle = pointer.active && now - pointer.at < 4200 && pointer.inside
    let targetLookX = 0, targetLookY = 0
    if (idle) {
      targetLookX = pointer.x
      targetLookY = pointer.y
    } else if (!reducedMotion.matches) {
      targetLookX = Math.sin(now / 4100) * 0.16
      targetLookY = Math.sin(now / 5600 + 1.3) * 0.1
    }
    look.x = approach(look.x,targetLookX,idle ? 6.5 : 2.4,seconds)
    look.y = approach(look.y,targetLookY,idle ? 6.5 : 2.4,seconds)
    if (model && loaded) {
      model.x = width / 2 + drag.x
      model.y = height * FALLBACK_MODEL[modelId].centerY + drag.y
      model.update(Math.min(app.ticker.deltaMS || 16.7,50))
    }
    if (now - sceneFrame > 42) {
      sceneFrame = now
      drawScene(now)
    }
  }

  async function selectModel(id) {
    if (id === 'nova') return false
    const definition = LIVE2D_MODELS.find(item => item.id === id)
    if (!definition || definition.disabled) return false
    if (!window.PIXI?.live2d?.Live2DModel) {
      failed = Error('Live2D 运行时未加载')
      setStatus('Live2D 运行时不可用')
      onFallback?.(failed)
      return false
    }
    const token = ++loadToken
    loaded = false
    setStatus('正在载入 Live2D 模型…')
    stageElement.dataset.modelState = 'loading'
    try {
      const next = await window.PIXI.live2d.Live2DModel.from(definition.url,{autoUpdate:false,autoInteract:false})
      if (token !== loadToken) {
        next.destroy()
        return false
      }
      if (model) {
        try { app.stage.removeChild(model) } catch {}
        try { model.destroy() } catch {}
      }
      model = next
      modelId = id
      model.anchor.set(0.5,FALLBACK_MODEL[id].anchorY)
      app.stage.addChild(model)
      paramIds = new Set(model.internalModel?.coreModel?._parameterIds || [])
      model.internalModel.on('beforeModelUpdate',() => applyParameters(model))
      lastParams = {}
      lastFrame = performance.now()
      loaded = true
      everLoaded = true
      failed = null
      stageElement.dataset.modelState = 'ready'
      setStatus('')
      layoutModel()
      if (id === 'hiyori') {
        try { model.motion('Idle') } catch {}
      }
      updateModelPanel()
      onModelChange?.(id,definition)
      return true
    } catch (error) {
      if (token !== loadToken) return false
      failed = error
      setStatus('Live2D 模型加载失败：' + (error.message || '资源不可用'),'error')
      stageElement.dataset.modelState = 'error'
      if (!everLoaded) onFallback?.(error)
      else updateModelPanel()
      return false
    }
  }

  function updateModelPanel() {
    const select = document.getElementById('modelPick')
    if (select) select.value = modelId
    const caption = document.getElementById('stageModelName')
    if (caption) caption.textContent = LIVE2D_MODELS.find(item => item.id === modelId)?.label || ''
  }

  function boot() {
    if (!window.PIXI?.live2d?.Live2DModel) {
      failed = Error('Live2D 运行时未加载')
      onFallback?.(failed)
      return
    }
    try {
      app = new window.PIXI.Application({
        view:canvas,
        width,
        height,
        backgroundAlpha:0,
        antialias:true,
        autoDensity:true,
        resolution:dpr,
        powerPreference:'high-performance'
      })
      app.ticker.add(tick)
    } catch (error) {
      failed = error
      onFallback?.(error)
      return
    }
    const observer = new ResizeObserver(measure)
    observer.observe(stageElement)
    measure()
    selectModel(modelId)
  }

  const stageApi = {
    boot,
    setScene(key) {
      scene = ['moon','dawn','ink','ember'].includes(key) ? key : 'moon'
      applyScene()
      drawScene(performance.now())
    },
    setPhase(next) {
      phase = next || 'idle'
      phaseAt = performance.now()
      if (['interrupted','listening','idle'].includes(phase)) mouth.open *= 0.25
    },
    setModel(id) {
      return selectModel(id)
    },
    reset,
    resize:measure,
    get modelId() {return modelId},
    get ready() {return loaded && !failed},
    getState() {
      return {
        engine:'Live2D Cubism 4 · pixi-live2d-display（本地浏览器渲染）',
        isCubism:true,
        fallback:Boolean(failed),
        loaded,
        modelId,
        modelLabel:LIVE2D_MODELS.find(item => item.id === modelId)?.label || '',
        modelUrl:LIVE2D_MODELS.find(item => item.id === modelId)?.url || '',
        parameterCount:paramIds.size,
        phases:Object.keys(PHASES),
        phase,
        scene,
        pointer:{x:Number(look.x.toFixed(3)),y:Number(look.y.toFixed(3)),active:pointer.active},
        drag:{active:drag.active,x:Number(drag.x.toFixed(1)),y:Number(drag.y.toFixed(1))},
        mouth:{open:Number(mouth.open.toFixed(4)),form:Number(mouth.form.toFixed(4)),a:Number(mouth.a.toFixed(4)),i:Number(mouth.i.toFixed(4)),u:Number(mouth.u.toFixed(4)),e:Number(mouth.e.toFixed(4)),o:Number(mouth.o.toFixed(4)),energy:Number(mouth.energy.toFixed(4)),source:'实际 TTS 输出的 AnalyserNode 音量包络 + 频谱启发式（非音素对齐）'},
        angles:{x:Number(angles.x.toFixed(2)),y:Number(angles.y.toFixed(2)),z:Number(angles.z.toFixed(2))},
        params:{...lastParams},
        error:failed ? String(failed.message || failed) : null
      }
    },
    destroy() {
      loadToken++
      try { app?.ticker?.remove(tick) } catch {}
      try { model?.destroy() } catch {}
      try { app?.destroy(true,{children:true}) } catch {}
      fx.remove()
      model = null
      app = null
      loaded = false
    }
  }
  applyScene()
  measure()
  return stageApi
}
