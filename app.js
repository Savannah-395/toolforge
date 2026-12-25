const one = (selector) => document.querySelector(selector);
const all = (selector) => Array.from(document.querySelectorAll(selector));
const locale = one('#language');
const translations = all('[data-zh]').map((e) => [e, e.textContent]);
const video = one('video');
const start = one('.start');
const download = one('.chapters a');
const englishDemo = video.getAttribute('src');
let pendingTime;
video.onloadedmetadata = () => {
  if (pendingTime !== undefined) video.currentTime = pendingTime;
  pendingTime = undefined;
};
function chooseDemo(chinese) {
  const src = chinese ? video.dataset.zhSrc : englishDemo;
  if (video.getAttribute('src') === src) return;
  const resume = !video.paused && !video.ended;
  pendingTime = video.ended ? 0 : (pendingTime ?? video.currentTime);
  if (pendingTime > 0) video.preload = 'metadata';
  video.src = src;
  download.href = src;
  download.download = chinese ? 'ToolForge-Demo-ZH.mp4' : 'ToolForge-Demo-EN.mp4';
  if (resume) play();
}
let zh = false;
function chooseLanguage(next) {
  zh = next;
  chooseDemo(zh);
  document.documentElement.lang = next ? 'zh-CN' : 'en';
  document.title = next ? 'ToolForge — 一份 API，三种工具。' : 'ToolForge — One API. Three tools.';
  translations.forEach(([el, en]) => (el.textContent = next ? el.dataset.zh : en));
  one('#language span').textContent = zh ? 'EN' : '中文';
  one('.primary').href = 'studio.html?lang=' + (zh ? 'zh' : 'en');
  for (const doc of all('.docs'))
    doc.href =
      'https://github.com/Savannah-395/toolforge/blob/main/docs/' +
      (zh ? 'guide.zh-CN.md' : 'guide.md');
  one('#menu').ariaLabel = zh ? '菜单' : 'Menu';
  one('.start').ariaLabel = zh ? '播放演示' : 'Play demo';
  one('.art img').alt = zh
    ? '一份 API 生成 MCP、CLI 和 Skill'
    : 'One API powers an MCP server, a CLI and an Agent Skill.';
  all('.copy').forEach((el) => (el.ariaLabel = zh ? '复制' : 'Copy'));
}
const language = new URL(location.href).searchParams.get('lang');
let pref;
try {
  pref = localStorage.getItem('tf-site-language');
} catch {}
chooseLanguage((language || pref || navigator.language).startsWith('zh'));
locale.onclick = () => {
  chooseLanguage(!zh);
  try {
    localStorage.setItem('tf-site-language', zh ? 'zh' : 'en');
  } catch {}
};
const menu = one('#menu');
function toggle(open) {
  menu.setAttribute('aria-expanded', String(open));
  one('nav').classList.toggle('open', open);
}
menu.onclick = () => toggle(menu.getAttribute('aria-expanded') !== 'true');
document.addEventListener('click', (e) => {
  if (!menu.contains(e.target)) toggle(false);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') toggle(false);
});

function group(selector, select) {
  const buttons = all(selector + ' button');
  buttons.forEach(
    (button, index) =>
      (button.onclick = () => {
        buttons.forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
        select(index);
      }),
  );
  select(0);
}
function code(text) {
  const box = one('#source');
  box.replaceChildren();
  const tokens = text.split(/("(?:\\.|[^"\\])*"|\btrue\b|\bfalse\b|--[\w-]+|## .*|\bGET\b)/g);
  tokens.forEach((part, i) => {
    if (i % 2 === 0) return box.append(document.createTextNode(part));
    const span = document.createElement('span');
    span.textContent = part;
    span.className = tokens[i + 1]?.startsWith(':') ? 'key' : part.startsWith('"') ? 'val' : 'lit';
    box.append(span);
  });
  box.scrollTop = 0;
}
group('#tools', (i) => {
  const sample = window.toolforgeSamples[i];
  code(sample.text);
  one('#filename').textContent = sample.file;
});
const commands = [
  one('#cmd').textContent.trim(),
  'docker compose up --build',
  'git clone https://github.com/Savannah-395/toolforge.git\ncd toolforge\nnpm ci --ignore-scripts\nnpm run build\nnpm run studio',
];
group('#modes', (i) => (one('#cmd').textContent = commands[i]));
for (const button of all('.copy')) {
  let timer;
  button.onclick = async () => {
    const target = document.getElementById(button.dataset.target);
    const label = button.querySelector('span');
    try {
      await navigator.clipboard.writeText(target.textContent);
      label.textContent = zh ? '已复制' : 'Copied';
    } catch {
      const range = document.createRange();
      range.selectNodeContents(target);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      label.textContent = zh ? '请复制' : 'Selected';
    }
    button.ariaLabel = label.textContent;
    clearTimeout(timer);
    timer = setTimeout(() => {
      label.textContent = zh ? '复制' : 'Copy';
      button.ariaLabel = label.textContent;
    }, 1700);
  };
}
async function play(time) {
  try {
    if (time !== undefined) {
      if (video.readyState >= 1) video.currentTime = time;
      else pendingTime = time;
    }
    await video.play();
  } catch (error) {
    if (error.name !== 'AbortError') start.hidden = false;
  }
}
start.onclick = () => play();
video.onplay = () => (start.hidden = true);
video.onended = () => (start.hidden = false);
one('.watch').onclick = () => play();
all('[data-time]').forEach((el) => (el.onclick = () => play(Number(el.dataset.time))));
if (location.hash === '#demo') one('#demo').scrollIntoView({ behavior: 'instant' });
if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const observer = new IntersectionObserver(
    (entries) => {
      for (const e of entries)
        if (e.isIntersecting) {
          e.target.classList.remove('entering');
          observer.unobserve(e.target);
        }
    },
    { rootMargin: '100px' },
  );
  for (const section of all('.show')) {
    if (section.getBoundingClientRect().top > innerHeight) section.classList.add('entering');
    observer.observe(section);
  }
}
