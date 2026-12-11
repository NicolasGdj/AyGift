import { markRaw } from '/vendor/vue.js';
import MarkdownIt from '/vendor/markdown-it.js';
import { render } from '/render/agent.js';
import { apiFetch } from './catalog-api.js';
import { agentProposal } from './agent-proposal.js';

const markdown = new MarkdownIt({ html: false, breaks: true });
markdown.validateLink = url => /^https?:\/\//i.test(url);
markdown.renderer.rules.link_open = (tokens, index, options, _env, renderer) => {
  tokens[index].attrSet('target', '_blank');
  tokens[index].attrSet('rel', 'noopener noreferrer');
  return renderer.renderToken(tokens, index, options);
};
markdown.renderer.rules.image = (tokens, index, options, env, renderer) =>
  markdown.utils.escapeHtml(renderer.renderInlineAsText(tokens[index].children, options, env));
for (const rule of ['th_open', 'td_open']) {
  markdown.renderer.rules[rule] = (tokens, index, options, _env, renderer) => {
    const token = tokens[index];
    const style = token.attrIndex('style');
    if (style !== -1) {
      const [[, alignment]] = token.attrs.splice(style, 1);
      token.attrSet('class', alignment.replace('text-align:', 'agent-align-'));
    }
    return renderer.renderToken(tokens, index, options);
  };
}

let socketScript;
function loadSocketClient() {
  socketScript ||= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/socket.io/socket.io.js';
    script.onload = () => resolve(window.io);
    script.onerror = () => { socketScript = null; script.remove(); reject(new Error('Socket indisponible')); };
    document.head.append(script);
  });
  return socketScript;
}

export default {
  render,
  components: { AgentProposal: agentProposal },
  props: { adminSession: String, categories: Array },
  emits: ['applied', 'article'],
  data() {
    return {
      state: null, channel: '', input: '', error: '', busy: false, disposed: false,
      editing: false, examplesOpen: false, photos: new Map(), socket: null, poller: null
    };
  },
  computed: {
    thinking() { return this.state?.phase === 'thinking'; },
    working() { return this.busy || this.thinking || this.state?.phase === 'busy'; },
    formattedReply() { return markdown.render(this.state?.reply?.text || ''); }
  },
  mounted() { this.connect(); },
  beforeUnmount() {
    this.disposed = true;
    this.disconnect();
  },
  methods: {
    async api(path, method = 'GET', body) {
      const response = await apiFetch('/api/agent/' + path, {
        method, headers: { 'X-AyGift-Browser': this.adminSession, 'Content-Type': 'application/json' },
        body: body && JSON.stringify(body)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const message = {
          401: 'Reconnectez-vous à l’administration pour utiliser l’Agent.',
          403: 'Cette session n’a plus accès à l’Agent.',
          404: path === 'session'
            ? 'L’Agent est indisponible.'
            : 'Cette session Agent a expiré. Reconnectez l’Agent pour reprendre.'
        }[response.status];
        throw Object.assign(new Error(message || data.error || 'Action indisponible. Réessayez.'), { status: response.status });
      }
      return data;
    },
    async connect() {
      this.busy = true;
      this.error = '';
      try {
        const { id, state } = await this.api('session', 'POST');
        if (this.disposed) return;
        this.channel = id;
        this.receive(state);
        const io = await loadSocketClient().catch(() => null);
        if (this.disposed) return;
        if (io) {
          this.socket = markRaw(io({ auth: { session: id, kind: this.adminSession } }));
          this.socket.on('agent:state', this.receive);
          this.socket.on('connect', this.stopPolling);
          this.socket.on('connect_error', this.startPolling);
          this.socket.on('disconnect', this.startPolling);
        } else this.startPolling();
      } catch (error) {
        this.error = error.message;
      } finally {
        this.busy = false;
      }
    },
    stopPolling() {
      clearInterval(this.poller);
      this.poller = null;
    },
    disconnect() {
      this.channel = '';
      this.stopPolling();
      this.socket?.disconnect();
      this.socket = null;
      for (const url of this.photos.values()) if (url) URL.revokeObjectURL(url);
      this.photos.clear();
    },
    handleRequestError(error) {
      this.error = error.message;
      if (![401, 403, 404].includes(error.status)) return;
      this.disconnect();
      this.state = null;
      this.editing = false;
    },
    startPolling() {
      if (this.disposed || !this.channel || this.poller) return;
      const channel = this.channel;
      let pending = false;
      const poller = setInterval(async () => {
        if (pending) return;
        pending = true;
        try {
          const state = await this.api(channel);
          if (this.poller === poller) this.receive(state);
        } catch (error) {
          if (this.poller === poller) this.handleRequestError(error);
        } finally {
          pending = false;
        }
      }, 1200);
      this.poller = poller;
    },
    receive(state) {
      if (this.disposed || state.sequence < (this.state?.sequence ?? 0)) return;
      this.state = state;
      this.updatePhotos(state.actions);
      if (!state.message) this.editing = false;
    },
    updatePhotos(actions) {
      const refs = new Set(actions.map(action => action.image).filter(image => image?.startsWith('draft-image:')));
      for (const [ref, url] of this.photos) {
        if (refs.has(ref)) continue;
        if (url) URL.revokeObjectURL(url);
        this.photos.delete(ref);
      }
      const channel = this.channel;
      for (const ref of refs) {
        if (this.photos.has(ref)) continue;
        this.photos.set(ref, '');
        apiFetch('/api/agent/' + channel + '/images/' + encodeURIComponent(ref), {
          headers: { 'X-AyGift-Browser': this.adminSession }
        }).then(response => response.ok ? response.blob() : null).then(photo => {
          if (photo && this.channel === channel && this.photos.has(ref) && !this.photos.get(ref)) {
            this.photos.set(ref, URL.createObjectURL(photo));
          }
        }).catch(() => { /* Keep the fallback photo when the draft photo is unavailable. */ });
      }
    },
    openArticle({ index, preview, item, categories, before }) {
      const { revision, actions } = this.state;
      const original = actions[index];
      this.$emit('article', {
        preview, item, categories, before,
        save: ({ name, category_id, description, price, image, imageData, link, owned }) => {
          const updated = actions.slice();
          updated[index] = {
            ...original, name, category: String(category_id), description: description || null,
            price, link: link || null, owned,
            image: image === item.image ? original.image : image || null
          };
          return this.updateArticleDraft({ revision, actions: updated, imageData, imageIndex: index });
        },
        remove: () => this.updateArticleDraft({ revision, actions: actions.filter((_, position) => position !== index) })
      });
    },
    async updateArticleDraft(body) {
      const channel = this.channel;
      if (!channel || this.working || this.state?.revision !== body.revision) {
        throw new Error('Le brouillon a changé. Fermez la fiche et rouvrez-la.');
      }
      this.busy = true;
      this.error = '';
      try {
        const state = await this.api(channel + '/draft', 'PATCH', body);
        if (this.channel === channel) this.receive(state);
      } catch (error) {
        if (this.channel === channel && [401, 403, 404].includes(error.status)) this.handleRequestError(error);
        throw error;
      } finally {
        this.busy = false;
      }
    },
    handleComposerEnter(event) {
      // Some input methods report the final composition key as Enter with key code 229.
      if (event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      if (!event.repeat) this.send();
    },
    async send() {
      if (this.working || this.state?.message || !this.input.trim()) return;
      const message = this.input.trim();
      await this.perform('/turn', 'POST', { message }, () => {
        this.input = '';
        this.examplesOpen = false;
        this.$nextTick(() => this.$refs.request?.focus());
      });
    },
    async perform(path, method, body, success) {
      const channel = this.channel;
      if (!channel) return;
      this.busy = true;
      this.error = '';
      try {
        const state = await this.api(channel + path, method, body);
        if (this.channel !== channel) return;
        this.receive(state);
        success?.();
      } catch (error) {
        if (this.channel === channel) this.handleRequestError(error);
      } finally {
        this.busy = false;
      }
    },
    saveDraft(actions) {
      return this.perform('/draft', 'PATCH', { revision: this.state.revision, actions }, () => { this.editing = false; });
    },
    approve() {
      if (this.working || this.editing || !this.state?.actions.length) return;
      return this.perform('/approve', 'POST', { revision: this.state.revision }, () => {
        this.$emit('applied');
        this.focusComposer();
      });
    },
    reject() {
      return this.perform('/reject', 'POST', { revision: this.state.revision }, this.focusComposer);
    },
    focusComposer() {
      this.$nextTick(() => this.$refs.composer?.focus());
    }
  }
};
