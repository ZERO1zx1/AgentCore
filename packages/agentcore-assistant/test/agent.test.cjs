const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { createAgent } = require('../dist/agent.js')

describe('Agent', () => {
  it('creates a bounded assistant with an empty registry', () => {
    const agent = createAgent()
    assert.ok(agent.getConfig().maxIterations > 0)
    assert.ok(agent.getConfig().maxToolCalls > 0)
    assert.deepEqual(agent.getToolRegistry().list(), [])
  })
})
