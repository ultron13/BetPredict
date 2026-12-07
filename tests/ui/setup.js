import '@testing-library/jest-dom/vitest'
import { afterEach } from 'vitest'
import { cleanup, configure } from '@testing-library/react'

// Pages and the assistant load on demand (I-09): their first import is compiled on the spot,
// which can take over the 1 s default on a loaded machine, so findBy*/waitFor wait up to 5 s.
configure({ asyncUtilTimeout: 5000 })

afterEach(() => {
  cleanup()
  window.history.replaceState(null, '', '/')
})
