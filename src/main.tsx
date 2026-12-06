import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/pixelify-sans/latin-500.css'
import '@fontsource/pixelify-sans/latin-700.css'
import './styles.css'
import { IS_LEARNING_EDITION } from './edition'
const App = lazy(() => import('./App'))
const AppRendererDemo = lazy(async () => ({
  default: (await import('./components/app-renderer/AppRendererDemo')).AppRendererDemo,
}))
const AiCreate = lazy(async () => ({ default: (await import('./components/ai-create/AiCreate')).AiCreate }))
const FirstLesson = lazy(async () => {
  const { Lesson, Library } = await import('./learning/first-lesson/Lesson')
  return { default: lesson === 'lost-found-v1' ? Lesson : Library }
})

const params = new URLSearchParams(location.search)
const lesson = params.get('lesson')
const practice = params.get('practice')
const classroom = IS_LEARNING_EDITION && location.pathname === '/'
if (classroom) document.documentElement.classList.add('m-enter')
if (classroom)
  document.title = practice
    ? '校园失物招领处 · BlockCraft AI'
    : lesson === 'lost-found-v1'
      ? '两只一模一样的水杯 · BlockCraft AI'
      : '学习工坊 · BlockCraft AI'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={<main role="status">正在打开工坊…</main>}>
      {window.location.pathname === '/demo' ? (
        <App />
      ) : window.location.pathname === '/app-renderer' ? (
        <AppRendererDemo />
      ) : classroom && lesson !== 'pocket-money-v1' ? (
        <FirstLesson />
      ) : (
        <AiCreate />
      )}
    </Suspense>
  </StrictMode>,
)
