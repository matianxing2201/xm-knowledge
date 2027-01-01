<script setup lang="ts">
import { ref } from 'vue'
import { useData, withBase } from 'vitepress'

defineProps<{ active: number; reading: boolean }>()
const emit = defineEmits<{ go: [chapter: number] }>()
const { isDark } = useData()
const menu = ref(false)
function search() {
  menu.value = false
  window.dispatchEvent(new CustomEvent('xm:open-search'))
}
</script>

<template>
  <header :class="{ reading, expanded: menu }" @keydown.esc="menu = false">
    <nav v-if="!reading" aria-label="镜头切换">
      <button
        v-for="(tab, index) in ['星球', '浪管', '腾空']"
        :key="tab"
        class="tab"
        :aria-current="active % 3 === index ? 'step' : undefined"
        @click="emit('go', index)"
      >
        {{ tab }}
      </button>
    </nav>
    <button v-else class="tab" @click="emit('go', 0)">↑ 回到星球</button>
    <div class="links" @click="menu = false">
      <a href="#articles">笔记</a><a href="#projects">专题</a> <a :href="withBase('/archive')">归档</a
      ><a href="#about">关于</a>
      <button v-if="reading" @click="isDark = !isDark">{{ isDark ? '浅色' : '深色' }}</button>
    </div>
    <button class="search" aria-label="搜索笔记" title="搜索笔记 (Ctrl K)" @click="search">
      <svg viewBox="0 0 24 24">
        <circle cx="10.8" cy="10.8" r="7" />
        <path d="m16 16 5 5" />
      </svg>
    </button>
    <a class="brand" href="#orbit" @click="menu = false">XM<span> Knowledge</span></a>
    <button class="menu" :aria-expanded="menu" aria-label="导航菜单" @click="menu = !menu">
      <svg viewBox="0 0 24 24"><path :d="menu ? 'M5 5L19 19M19 5L5 19' : 'M3 7h18M3 17h18'" /></svg>
    </button>
  </header>
</template>

<style scoped>
header {
  position: fixed;
  inset: 0 0 auto;
  z-index: 40;
  display: flex;
  align-items: center;
  gap: 22px;
  padding: 22px 32px;
  color: #0d2b30;
  transition: background 0.3s;
}
header.reading {
  color: var(--ink);
  background: var(--paper);
  border-bottom: 1px solid var(--line);
}
nav,
.links {
  display: flex;
  align-items: center;
  gap: 6px;
}
.tab {
  height: 37px;
  padding: 0 19px;
  border: 1px solid currentColor;
  border-radius: 99px;
  font-size: 15px;
  font-weight: 600;
}
.tab:hover {
  background: #0d2b301e;
}
.tab[aria-current] {
  background: #0d2b30;
  color: #fffaf0;
  border-color: #0d2b30;
}
.brand {
  font:
    800 25px/1 'Funnel Display Variable',
    sans-serif;
  letter-spacing: -0.045em;
}
.links {
  margin-left: auto;
  gap: 28px;
  font-size: 15px;
  font-weight: 650;
}
a {
  color: inherit;
  text-decoration: none;
}
.links a:hover,
.links button:hover {
  text-decoration: underline;
  text-underline-offset: 5px;
}
.search,
.menu {
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
}
svg {
  width: 22px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2;
  stroke-linecap: round;
}
.menu {
  display: none;
}
@media (max-width: 940px) {
  header {
    padding: 16px 18px;
    gap: 8px;
  }
  .links {
    display: none;
  }
  .menu {
    display: grid;
  }
  .search {
    margin-left: auto;
  }
  .expanded {
    background: #ffcc56;
  }
  .expanded .links {
    display: flex;
    position: absolute;
    top: 100%;
    left: 0;
    right: 0;
    padding: 16px 20px;
    justify-content: space-around;
    gap: 8px;
    background: inherit;
  }
  .tab {
    padding: 0 13px;
  }
}
@media (max-width: 560px) {
  header {
    padding: 12px;
    gap: 3px;
  }
  .brand span {
    display: none;
  }
  .tab {
    font-size: 13px;
    height: 34px;
    padding: 0 11px;
  }
  nav {
    gap: 4px;
  }
  .brand {
    font-size: 21px;
  }
}
</style>
