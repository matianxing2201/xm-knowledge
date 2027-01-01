<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { withBase } from 'vitepress'
import '@fontsource-variable/funnel-display'
import NavbarSection from './NavbarSection.vue'
import type { World } from './world/World'
import type { Post } from '../../posts.data'

defineProps<{ notes: Post[] }>()
const emit = defineEmits<{ select: [category: string] }>()
const chapters = [
  {
    label: 'OPEN WATER',
    lines: ['我的', '学习笔记'],
    layout: 'left',
    text: '从 Web 开发到 AI，记录每一次动手实践。',
    topics: ['全部'],
  },
  {
    label: 'THE POCKET',
    lines: ['Web &', 'App'],
    layout: 'right',
    text: '从 Vue 组件到 Flutter 应用上架。',
    topics: ['Web', 'App'],
  },
  {
    label: 'THE LIP',
    lines: ['探索', 'AI 应用'],
    layout: 'left',
    text: '搭建 Agent，试验不同的 RAG 检索策略。',
    topics: ['AI'],
  },
  {
    label: 'BACK IN ORBIT',
    lines: ['部署上线', '继续探索'],
    layout: 'split',
    text: '用 Docker 把项目部署到云端。',
    topics: ['Docker'],
  },
]
const last = chapters.length - 1
const track = ref<HTMLElement>()
const stage = ref<HTMLElement>()
const active = ref(0)
const ready = ref(false)
const reading = ref(false)
const fallback = ref(false)
const paused = ref(false)
const reduced = ref(false)
let world: World | undefined
let visible = true,
  disposed = false
let motion: MediaQueryList
let observer: IntersectionObserver
let goal = 0

function scrollLength() {
  return Math.max(1, track.value!.offsetHeight - stage.value!.clientHeight)
}
function go(index: number) {
  const top = track.value!.getBoundingClientRect().top + window.scrollY
  window.scrollTo({
    top: top + (index / last) * scrollLength(),
    behavior: reduced.value ? 'instant' : 'smooth',
  })
}
function scroll() {
  const y = -track.value!.getBoundingClientRect().top
  const length = scrollLength()
  reading.value = y > length + 24
  const p = Math.max(0, Math.min(last, (y / length) * last))
  const i = Math.min(last - 1, Math.floor(p))
  const t = Math.max(0, Math.min(1, (p - i - 0.14) / 0.72))
  goal = i + t * t * (3 - 2 * t)
  const next = Math.round(goal)
  if (world) {
    world.goal = goal
    if (world.still && active.value !== next && ready.value) world.frame(0)
  }
  active.value = next
}
function resize() {
  if (world) world.resize(stage.value!.clientWidth, stage.value!.clientHeight)
  scroll()
}
function syncPlayback() {
  if (!world || !ready.value) return
  world.still = reduced.value || paused.value
  if (document.hidden || !visible || world.still) {
    world.stop()
    if (world.still && visible && !document.hidden) world.frame(0)
  } else world.start()
}
function preferences() {
  reduced.value = motion.matches
  syncPlayback()
}
function toggle() {
  paused.value = !paused.value
  syncPlayback()
}
function handleKey(e: KeyboardEvent) {
  if (
    reading.value ||
    e.defaultPrevented ||
    e.altKey ||
    e.ctrlKey ||
    e.metaKey ||
    (e.target as HTMLElement)?.closest('input,textarea,[contenteditable]')
  )
    return
  const delta = ['ArrowDown', 'ArrowRight', 'PageDown'].includes(e.key)
    ? 1
    : ['ArrowUp', 'ArrowLeft', 'PageUp'].includes(e.key)
      ? -1
      : 0
  const next = active.value + delta
  if (delta && next >= 0 && next <= last) {
    e.preventDefault()
    go(next)
  }
}
function usePoster() {
  if (disposed || fallback.value) return
  fallback.value = true
  ready.value = true
  world?.dispose()
  world = undefined
}
onMounted(async () => {
  motion = matchMedia('(prefers-reduced-motion: reduce)')
  preferences()
  motion.addEventListener('change', preferences)
  window.addEventListener('scroll', scroll, { passive: true })
  window.addEventListener('resize', resize)
  window.addEventListener('keydown', handleKey)
  document.addEventListener('visibilitychange', syncPlayback)
  observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    syncPlayback()
  })
  observer.observe(stage.value!)
  scroll()
  try {
    if (!window.WebGL2RenderingContext) return usePoster()
    const { World } = await import('./world/World')
    if (disposed) return
    const canvas = stage.value!.appendChild(document.createElement('canvas'))
    canvas.addEventListener('webglcontextlost', usePoster, { once: true })
    world = new World(canvas, { still: reduced.value })
    resize()
    world.s = goal
    await world.load(withBase('/assets/surfer.glb?v=xm-toy-01'))
    if (disposed) return
    ready.value = true
    syncPlayback()
  } catch (error) {
    console.warn('无法加载冲浪场景，显示静态预览', error)
    usePoster()
  }
})
onUnmounted(() => {
  disposed = true
  observer.disconnect()
  motion.removeEventListener('change', preferences)
  window.removeEventListener('scroll', scroll)
  window.removeEventListener('resize', resize)
  window.removeEventListener('keydown', handleKey)
  document.removeEventListener('visibilitychange', syncPlayback)
  world?.dispose()
})
</script>

<template>
  <section id="orbit" ref="track" class="track">
    <NavbarSection :active="active" :reading="reading" @go="go" />
    <div class="sky" :data-ready="ready">
      <picture v-if="!ready || fallback" class="poster" aria-hidden="true">
        <source
          media="(max-aspect-ratio: 1)"
          :srcset="withBase('/assets/surf-tall-' + active + '.webp?v=xm-toy-01')"
        />
        <img :src="withBase('/assets/surf-wide-' + active + '.webp?v=xm-toy-01')" alt="" fetchpriority="high" />
      </picture>
      <div ref="stage" class="stage" :class="{ fallback }" aria-hidden="true" />
      <section
        v-for="(chapter, i) in chapters"
        :key="chapter.label"
        :data-active="active === i"
        class="chapter"
        :data-layout="chapter.layout"
        :inert="active !== i"
      >
        <p class="label">[0{{ i + 1 }}] &nbsp;{{ chapter.label }}</p>
        <component :is="i ? 'h2' : 'h1'" class="title">
          <span v-for="(line, j) in chapter.lines" :key="line" class="line">
            <span
              v-for="(word, k) in line"
              :key="k"
              class="word"
              :style="{ '--i': j * chapter.lines[0].length + k }"
              >{{ word }}</span
            >
          </span>
        </component>
        <div class="text">
          <p>{{ chapter.text }}</p>
          <a v-for="name in chapter.topics" :key="name" href="#articles" @click="emit('select', name)">
            {{ name === '全部' ? '浏览 ' + notes.length + ' 篇笔记' : name + ' 笔记' }} ↘
          </a>
        </div>
        <button v-if="i === last" class="again" @click="go(0)">再冲一次 ↺</button>
      </section>
      <div class="dots">
        <button
          v-for="(chapter, i) in chapters"
          :key="i"
          :aria-label="'第 ' + (i + 1) + ' 幕 ' + chapter.lines.join('')"
          :aria-current="active === i ? 'step' : undefined"
          @click="go(i)"
        />
      </div>
      <div v-if="active !== last" class="step">
        <button @click="go(active + 1)"><span>↓</span> 向下滚动</button>
        <button
          v-if="!fallback && !reduced"
          @click="toggle"
          :aria-label="paused ? '播放动画' : '暂停动画'"
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path :d="paused ? 'M6 4L16 10L6 16Z' : 'M7 4V16M13 4V16'" />
          </svg>
        </button>
      </div>
    </div>
  </section>
</template>
<style scoped src="./planet.css"></style>
