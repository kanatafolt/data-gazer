export default {
  async scheduled(event, env) {
    await env.DB.prepare('DELETE FROM channels WHERE full_check <= unixepoch()-20*86400').run()
  },
  async fetch() {
    return new Response('Data Gazer')
  }
}
