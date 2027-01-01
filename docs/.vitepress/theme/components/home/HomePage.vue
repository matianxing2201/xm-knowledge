<script setup lang="ts">
import { computed, ref } from 'vue'
import { withBase } from 'vitepress'
import SearchModal from './SearchModal.vue'
import PlanetHero from './PlanetHero.vue'
import { useArticles } from '../../composables/useArticles'
import type { Post } from '../../posts.data'

const articles = useArticles()
const notes = computed(() =>
  articles.value
    .filter((post) => !/\/(?:index(?:\.html)?)?$/.test(post.url))
    .sort((a, b) => Date.parse(b.lastUpdated || b.date) - Date.parse(a.lastUpdated || a.date)),
)
const topics: Record<Post['category'], string> = {
  Web: 'Vue · React · TypeScript · Vite',
  AI: 'Agent · RAG · Ollama · Spring AI',
  Docker: '容器 · 镜像 · 服务部署',
  App: 'Flutter · Android · iOS',
  Java: 'Spring · JVM',
  Go: 'Go 语言',
}
const categories = Object.keys(topics) as Post['category'][]
const active = ref('全部')
const limit = ref(6)
const filtered = computed(() =>
  notes.value.filter((n) => active.value === '全部' || n.category === active.value),
)
const count = (category: string) => notes.value.filter((n) => n.category === category).length
function select(name: string) {
  active.value = name
  limit.value = 6
}
</script>

<template>
  <div class="home-root">
    <SearchModal :articles="notes" />
    <main>
      <PlanetHero :notes="notes" @select="select" />
      <section id="articles" class="shelf">
        <div class="row">
          <h2>最近更新</h2>
          <a :href="withBase('/archive')">全部归档 ↗</a>
        </div>
        <div class="filters" aria-label="按主题筛选笔记">
          <button
            v-for="name in ['全部', ...categories.filter(count)]"
            :key="name"
            :aria-pressed="active === name"
            @click="select(name)"
          >
            {{ name }}
          </button>
        </div>
        <a
          v-for="post in filtered.slice(0, limit)"
          :key="post.url"
          :href="withBase(post.url)"
          class="entry"
        >
          <span>{{ post.category }}</span
          ><strong>{{ post.title }}</strong>
          <time>{{ (post.lastUpdated || post.date).slice(0, 10) }}</time
          ><b>↗</b>
        </a>
        <button
          v-if="filtered.length > 6"
          class="more"
          @click="limit = limit >= filtered.length ? 6 : limit + 12"
        >
          {{ limit >= filtered.length ? '收起笔记 ↑' : '查看更多 ↓' }}
        </button>
      </section>
      <section id="projects" class="shelf">
        <h2>学习专题</h2>
        <div class="topics">
          <a
            v-for="name in categories"
            :key="name"
            :href="count(name) ? '#articles' : withBase('/' + name.toLowerCase() + '/')"
            @click="count(name) && select(name)"
          >
            <strong>{{ name }}</strong
            ><span>{{ count(name) ? count(name) + ' 篇' : '迁移中' }} ↗</span>
            <p>{{ topics[name] }}</p>
          </a>
        </div>
      </section>
      <section id="about" class="shelf">
        <h2>关于本站</h2>
        <p>
          我是
          <a href="https://github.com/matianxing2201">Matianxing</a
          >。这里存放着我学习编程时遇到的问题、做过的实验和找到的答案。
        </p>
      </section>
    </main>
    <footer class="shelf row">
      <span>© XM Knowledge</span><a href="https://github.com/matianxing2201/xm-knowledge">GitHub ↗</a
      ><a :href="withBase('/feed.xml')">RSS ↗</a>
    </footer>
  </div>
</template>

<style scoped>
.home-root {
  --ink: #112d48;
  --muted: #567189;
  --paper: #f6fbff;
  --line: #dce7ef;
  --tint: #007683;
  background: var(--paper);
  color: var(--ink);
  font-family: var(--font-body);
  overflow: clip;
}
:global(.dark) .home-root {
  --ink: #f3f8ff;
  --muted: #9ab0c7;
  --paper: #081729;
  --line: #23374c;
  --tint: #6ee4df;
}
.shelf {
  width: min(1100px, 88%);
  margin: auto;
  padding: 84px 0 24px;
  scroll-margin-top: 24px;
}
.row,
.filters,
.entry {
  display: flex;
  align-items: center;
  gap: 22px;
}
.row {
  justify-content: space-between;
}
.shelf h2 {
  font-size: clamp(26px, 3vw, 38px);
  font-weight: 800;
  line-height: 1.3;
}
.shelf a {
  color: var(--tint);
  text-decoration: none;
  font-weight: 600;
  font-size: 14px;
}
.filters {
  gap: 10px;
  margin: 26px 0;
  flex-wrap: wrap;
}
.filters button,
.more {
  border: 1px solid var(--line);
  padding: 7px 17px;
  border-radius: 34px;
  font-size: 14px;
}
.filters [aria-pressed='true'],
.shelf button:hover {
  background: var(--ink);
  color: var(--paper);
}
.entry {
  padding: 23px 6px;
  border-bottom: 1px solid var(--line);
}
.entry strong {
  flex: 1;
  color: var(--ink);
  font-size: 17px;
  transition: transform 0.25s;
}
.entry:hover strong {
  transform: translateX(6px);
  color: var(--tint);
}
.entry span {
  width: 74px;
}
.entry time,
.topics span {
  color: var(--muted);
  font: 12px var(--font-code);
}
.more {
  display: block;
  margin: 30px auto 0;
}
.topics {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 16px;
  margin-top: 25px;
}
.topics a {
  padding: 24px;
  border: 1px solid var(--line);
  border-radius: 18px;
  transition: 0.25s;
}
.topics a:hover {
  transform: translateY(-5px);
  border-color: var(--tint);
}
.topics strong {
  color: var(--ink);
  font-size: 23px;
}
.topics span {
  float: right;
}
.shelf p {
  margin: 16px 0;
  color: var(--muted);
  font-weight: 400;
  line-height: 1.8;
}
.topics p {
  margin-bottom: 0;
}
footer.shelf {
  border-top: 1px solid var(--line);
  padding: 26px 0;
  margin-top: 56px;
  font-size: 13px;
  color: var(--muted);
}
footer span {
  margin-right: auto;
}
@media (max-width: 840px) {
  .topics {
    grid-template-columns: 1fr 1fr;
  }
  .entry time {
    display: none;
  }
}
@media (max-width: 580px) {
  .topics {
    grid-template-columns: 1fr;
  }
  .filters button {
    padding: 5px 10px;
  }
  .filters,
  .entry {
    gap: 8px;
  }
  .entry span {
    width: 56px;
  }
  .entry strong {
    font-size: 15px;
  }
}
</style>
