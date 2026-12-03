const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { AgentCoreMcpServer } = require('../dist/server.js')

describe('AgentCoreMcpServer', () => {
  it('constructs and registers all MCP tools', () => {
    const server = new AgentCoreMcpServer()
    assert.equal(server.getAgent().getToolRegistry().list().length, 16)
  })
})
