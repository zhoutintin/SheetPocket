import '@testing-library/jest-dom/vitest'

if (typeof window !== 'undefined') {
  if (!window.requestAnimationFrame) {
    window.requestAnimationFrame = (callback) =>
      window.setTimeout(() => callback(performance.now()), 0)
    window.cancelAnimationFrame = (handle) => window.clearTimeout(handle)
  }
  if (typeof HTMLElement !== 'undefined' && !HTMLElement.prototype.scrollIntoView) {
    HTMLElement.prototype.scrollIntoView = () => undefined
  }
  if (typeof HTMLElement !== 'undefined' && !HTMLElement.prototype.scrollTo) {
    HTMLElement.prototype.scrollTo = () => undefined
  }
}
