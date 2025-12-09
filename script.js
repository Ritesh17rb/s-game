// --- 1. Utilities ---
const $ = (s, parent = document) => parent.querySelector(s);
const $$ = (s, parent = document) => Array.from(parent.querySelectorAll(s));

// Robust JSON parser with "Stutter Fix"
function parseRelaxedJSON(str) {
  // 1. Remove Markdown code blocks
  let text = str.replace(/```json/g, '').replace(/```/g, '').trim();

  // 2. Identify if we are looking for an Object or an Array
  const firstBrace = text.indexOf('{');
  const firstBracket = text.indexOf('[');
  
  let startChar = '{';
  let endChar = '}';
  let startIndex = firstBrace;

  // Use Array mode if '[' appears before '{' or if '{' is not found
  if (firstBracket !== -1 && (firstBrace === -1 || firstBracket < firstBrace)) {
    startIndex = firstBracket;
    startChar = '[';
    endChar = ']';
  }

  const endIndex = text.lastIndexOf(endChar);

  // 3. Scan for valid JSON
  while (startIndex !== -1 && startIndex < endIndex) {
    try {
      const potentialJSON = text.substring(startIndex, endIndex + 1);
      return JSON.parse(potentialJSON);
    } catch (e) {
      // If parsing failed, try the next start char
      startIndex = text.indexOf(startChar, startIndex + 1);
    }
  }

  // 4. Fallback: Relaxed Evaluation
  try {
    const looseStart = text.indexOf(startChar);
    const looseEnd = text.lastIndexOf(endChar);
    if (looseStart !== -1 && looseEnd > looseStart) {
        const looseText = text.substring(looseStart, looseEnd + 1);
        return (new Function(`return ${looseText}`))();
    }
  } catch (e) { /* ignore */ }

  throw new Error(`Could not recover JSON from: ${text.substring(0, 30)}...`);
}

async function showAlert(t,m){try{const x=await import("https://cdn.jsdelivr.net/npm/bootstrap-alert@1/+esm");const a=(m||"").split("<br>");x.bootstrapAlert({body:a.length>1?a.slice(1).join("<br>"):m,title:a.length>1?a[0]:undefined,color:t,position:"top-0 end-0",replace:true,autohide:true,delay:5000});if(!window.__toastStyle){const st=document.createElement('style');st.textContent='.toast{border-radius:.5rem!important;overflow:hidden;box-shadow:0 .25rem .75rem rgba(0,0,0,.15)}.toast-header{border-radius:.5rem .5rem 0 0!important}.toast-body{border-radius:0 0 .5rem .5rem!important}';document.head.appendChild(st);window.__toastStyle=st;}}catch{const el=document.createElement("div");el.className="alert alert-"+(t||"info")+" alert-dismissible fade show rounded-3 shadow";el.innerHTML=m+"<button type=\"button\" class=\"btn-close\" data-bs-dismiss=\"alert\" aria-label=\"Close\"></button>";(document.querySelector("#alerts")||document.body).appendChild(el);setTimeout(()=>el.remove(),5000);}}// Dynamic Import Loader
// Dynamic Import Loader
const load = async (lib) => import({
  // Use esm.sh which bundles dependencies correctly for browser usage
  sb: 'https://esm.sh/@supabase/supabase-js@2', 
  llm: 'https://cdn.jsdelivr.net/npm/asyncllm@2/+esm',
  md: 'https://cdn.jsdelivr.net/npm/marked@12/+esm',
  ui: 'https://cdn.jsdelivr.net/npm/bootstrap-llm-provider@1/+esm',
  auth: 'https://cdn.jsdelivr.net/npm/supabase-oauth-popup@1/dist/index.js'
}[lib]);

// --- 2. State & Constants ---
const CFG_KEY = "bootstrapLLMProvider_openaiConfig";
const SB_CONFIG = {
  url: "https://nnqutlsuisayoqvfyefh.supabase.co",
  key: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5ucXV0bHN1aXNheW9xdmZ5ZWZoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjQwOTM0MzksImV4cCI6MjA3OTY2OTQzOX0.y5M_9F2wKDZ9D0BSlmrObE-JRwkrWVUMMYwKZuz1-fo"
};

// Default Config for fallback (when file:// fetch fails)
const state = {
  user: null,
  session: null,
  signedInToastShown: false
};

let sbClient; // Supabase Client Instance

// --- 3. Core Initialization ---
// --- 3. Core Initialization ---
async function init() {
  // A. Initialize Supabase (Safe Mode)
  try {
    const { createClient } = await load('sb');
    sbClient = createClient(SB_CONFIG.url, SB_CONFIG.key, {
      auth: { 
        detectSessionInUrl: true,
        persistSession: true, 
        autoRefreshToken: true 
      }
    });

    // Handle Auth State
    const { data } = await sbClient.auth.getSession();
    updateAuth(data?.session);
    sbClient.auth.onAuthStateChange((evt, s) => {
      const hadUser = !!state.user; // before update
      updateAuth(s);
      if (evt === 'SIGNED_IN' && !hadUser && !state.signedInToastShown) {
        state.signedInToastShown = true;
        showAlert('success', 'Signed in successfully<br><small>'+(s?.user?.email||'')+'</small>');
      }
      if (evt === 'SIGNED_OUT') { state.signedInToastShown = false; showAlert('danger', 'Signed out successfully.'); }
    });
  } catch (err) {
    console.warn("Supabase initialization failed (offline or config error). Auth disabled.", err);
  }

  // B. Restore UI State (LLM Config)
  const savedLLM = getLLMConfig();
  if (savedLLM.baseUrl) checkGate();

  // C. Start Board Game
  const boardView = $('#board-game-view');
  if (boardView) {
      boardView.style.display = 'block';
      boardView.classList.add('active');
      if (!boardGameInstance) {
          boardGameInstance = new BoardGame('#board-game-view', askLLM);
          await boardGameInstance.init();
      }
  }
}



let boardGameInstance = null;
// toggleMode removed


// --- 4. Authentication Logic ---
function updateAuth(session) {
  state.user = session?.user || null;
  const isAuth = !!state.user;

  // Toggle Navbar Buttons
  $('#auth-btn').classList.toggle('d-none', isAuth);
  $('#profile-btn').classList.toggle('d-none', !isAuth);
  $('#signout-btn').classList.toggle('d-none', !isAuth);

  // Enable/Disable Demo Buttons - Moved to Board logic if needed, or removed.


  checkGate();
}

// --- 5. LLM Integration (Unified) ---
function getLLMConfig() {
  try {
    return JSON.parse(localStorage.getItem(CFG_KEY)) || {};
  } catch {
    return {};
  }
}

async function* askLLM(history) {
  const { asyncLLM } = await load('llm');
  const cfg = getLLMConfig();
  
  if (!cfg.baseUrl) throw new Error("Please configure LLM settings first.");

  const model = ($('#model') && $('#model').value) || cfg.models?.[0] || 'gpt-4o-mini';
  const systemPrompt = "You are a creative game master.";
  const url = `${cfg.baseUrl.replace(/\/$/, '')}/chat/completions`;
  
  const headers = {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${cfg.apiKey}`
  };
  
  const body = {
    model,
    stream: true,
    messages: [{ role: 'system', content: systemPrompt }, ...history]
  };

  try {
    // Attempt Streaming
    for await (const chunk of asyncLLM(url, { method: 'POST', headers, body: JSON.stringify(body) })) {
      if (chunk.error) throw new Error(chunk.error);
      if (chunk.content) yield chunk.content; // yield text chunk
    }
  } catch (e) {
    // Fallback to standard fetch if stream fails
    console.warn("Stream failed, falling back to fetch", e);
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...body, stream: false })
    });
    const data = await res.json();
    yield data.choices?.[0]?.message?.content || "";
  }
}

// --- 6. UI & Chat Rendering ---
async function renderMD(text) {
  try {
    const { marked } = await load('md');
    return marked.parse(text || '');
  } catch {
    return (text || '').replace(/\n/g, '<br>');
  }
}

// appendMsg removed


// Chat handling removed


// --- 7. Game Logic ---
// startGame removed


// Demo rendering removed


// --- 8. Event Handling & Helpers ---
const setLoading = (isDisabled) => {
  $('#user-input').disabled = isDisabled;
  $('#send-btn').disabled = isDisabled;
};

const checkGate = () => {
  const hasConfig = !!getLLMConfig().baseUrl;
  // const isChatActive = state.msgs.length > 0 || !!state.session || $('#chat').children.length > 0;
  
  // Allow typing in Fresh mode; else require config + active chat
  // const canType = state.isFresh || (hasConfig && isChatActive);
  // setLoading(!canType);
};

// Global Event Listener (Delegation)
document.addEventListener('click', async (e) => {
  const target = e.target;

  // Start Demo Button handling removed


  // Configure LLM Button
  if (target.closest('#configure-llm')) {
    try {
      if (!state.user) showAlert('warning', 'Sign in to save LLM settings.');
      const { openaiConfig } = await load('ui'); const prev=getLLMConfig().baseUrl,prevK=getLLMConfig().apiKey; await openaiConfig({ show: true }); checkGate(); const next=getLLMConfig().baseUrl,nextK=getLLMConfig().apiKey; if(next && (next!==prev || nextK!==prevK)) showAlert('success','LLM configured');
    } catch { }
  }

  // Auth: Sign In
  if (target.closest('#auth-btn')) {
    if (!sbClient) {
        showAlert('danger', '<b>Authentication Unavailable</b><br>Could not connect to the database. Check your internet or config.');
        return;
    }
    try {
      const popup = await load('auth');
      await popup.default(sbClient, { provider: 'google' });
    } catch (e) {
      console.warn("Auth popup failed", e);
      if (sbClient && sbClient.auth) {
        sbClient.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.href } })
            .catch(() => showAlert('danger', 'Sign in failed.'));
      }
    }
  }

  // Auth: Sign Out
  if (target.closest('#signout-btn')) {
    if (sbClient && sbClient.auth) await sbClient.auth.signOut();
  }

  // Profile: Load Sessions
  if (target.closest('#profile-btn')) {
    const modal = new bootstrap.Modal($('#profile-modal'));
    modal.show();
    const list = $('#session-list');
    const messagesBox = $('#session-messages');
    list.innerHTML = "<div class='p-3 text-center'>Loading...</div>";
    messagesBox.innerHTML = '';

    const { data } = await sbClient.from('game_sessions')
      .select('*').order('created_at', { ascending: false });

    list.innerHTML = '';
    state.selectedSession = null;
    $('#continue-session').disabled = true;
    $('#delete-session').disabled = true;
    
    // Render History List
    (data || []).forEach(sess => {
      const btn = document.createElement('button');
      btn.className = 'list-group-item list-group-item-action small';
      btn.innerText = `Session ${sess.id.slice(0, 8)} (${new Date(sess.created_at).toLocaleString()})`;
      
      btn.onclick = async () => {
        state.selectedSession = sess;
        const { data: msgs } = await sbClient.from('chat_messages')
          .select('*').eq('session_id', sess.id).order('created_at');
          
        // Preview in modal right pane
        messagesBox.innerHTML = '';
        (msgs || []).forEach(m => {
          const bubble = document.createElement('div');
          bubble.className = `chat-msg-wrap ${m.role === 'ai' ? 'msg-ai' : 'msg-user text-end'}`;
          bubble.innerHTML = `<small class=\"text-muted\">${m.role === 'ai' ? '<i class=\"bi bi-cpu-fill\"></i> Advisor' : 'You <i class=\"bi bi-person-circle\"></i>'}</small>
                              <div class=\"bubble p-2 rounded-3 d-inline-block text-start\">${m.content}</div>`;
          messagesBox.appendChild(bubble);
        });
        $('#continue-session').disabled = false;
        $('#delete-session').disabled = false;
      };
      list.appendChild(btn);
    });

    // Continue: restore chat and close modal
    $('#continue-session').onclick = async () => {
      if (!state.selectedSession) return;
      state.session = state.selectedSession;
      const { data: msgs } = await sbClient.from('chat_messages')
        .select('*').eq('session_id', state.session.id).order('created_at');
      $('#chat').innerHTML = '';
      state.msgs = [];
      (msgs || []).forEach(m => {
        state.msgs.push({ role: m.role === 'ai' ? 'assistant' : 'user', content: m.content });
        appendMsg(m.role, m.content);
      });
      checkGate();
      bootstrap.Modal.getInstance($('#profile-modal')).hide();
    };

    // Delete session (and its messages)
    $('#delete-session').onclick = async () => {
      if (!state.selectedSession) return;
      await sbClient.from('chat_messages').delete().eq('session_id', state.selectedSession.id);
      await sbClient.from('game_sessions').delete().eq('id', state.selectedSession.id);
      showAlert('info', 'Session deleted.');
      bootstrap.Modal.getInstance($('#profile-modal')).hide();
    };
  }
});

// Input Handling
// Input handling removed


// Start
window.addEventListener('load', init);





// --- 9. Sound Effects ---
class SoundEffects {
    constructor() {
        this.ctx = new (window.AudioContext || window.webkitAudioContext)();
        this.enabled = true;
    }
    playTone(freq, duration, type = 'sine') {
        if (!this.enabled) return;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.frequency.value = freq;
        osc.type = type;
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start();
        gain.gain.exponentialRampToValueAtTime(0.00001, this.ctx.currentTime + duration);
        osc.stop(this.ctx.currentTime + duration);
    }
    playClick() { this.playTone(800, 0.05, 'square'); }
    playCorrect() { 
        this.playTone(600, 0.1, 'sine'); 
        setTimeout(() => this.playTone(900, 0.2, 'sine'), 100); 
    }
    playWrong() { this.playTone(200, 0.3, 'sawtooth'); }
    playWin() {
        [400, 500, 600, 800].forEach((f, i) => setTimeout(() => this.playTone(f, 0.2, 'square'), i*100));
    }
}

class BoardGame {
  constructor(containerId, askLLMFn) {
    this.container = document.querySelector(containerId);
    this.askLLM = askLLMFn;
    this.playerPosition = 0;
    this.score = 1000;
    this.xp = 0;
    this.domain = "";
    this.tiles = [];
    this.isRolling = false;
    this.boardSize = 20;
    this.currency = "Credits";
    this.combo = 0;
    this.combo = 0;
    this.inventory = { insurance: 0, doubleRoll: 0, hint: 0 };
    this.sounds = new SoundEffects();
  }

  async init() {
    this.renderSetup();
  }

  renderSetup() {
    this.container.innerHTML = `
      <div class="h-100 d-flex flex-column justify-content-center align-items-center text-white text-center p-5 font-monospace">
        <h1 class="display-4 mb-4"><i class="bi bi-joystick"></i> Game Generator</h1>
        <p class="lead mb-4">Turn any subject into a playable strategy board game.</p>
        
        <div class="card bg-dark border-light w-100" style="max-width: 500px">
          <div class="card-body p-4">
            <h5 class="card-title mb-3">Choose your Challenge</h5>
            <div class="mb-3 text-start">
              <label class="form-label text-warning mb-1">What do you want to master?</label>
              <input type="text" id="domain-input" class="form-control form-control-lg bg-black text-white border-secondary" placeholder="e.g. Quantum Physics, Startup Law, Indian History...">
            </div>
            <div class="d-grid">
              <button id="start-game-btn" class="btn btn-success btn-lg">
                <i class="bi bi-stars"></i> Generate Game Board
              </button>
            </div>
          </div>
        </div>
        
        <div class="mt-4 text-white-50 small">
          <i class="bi bi-cpu"></i> Powered by your LLM Advisor
        </div>
      </div>
    `;

    this.container.querySelector('#start-game-btn').onclick = () => {
      const input = this.container.querySelector('#domain-input').value.trim();
      if (!input) return;
      this.domain = input;
      this.startGameGeneration();
    };
  }

  async startGameGeneration() {
    this.renderLayout(true); 
    await this.generateBoardContent(this.domain);
  }

  renderLayout(isLoading = false) {
    this.container.innerHTML = `
      <div class="score-panel justify-content-center">
        <div class="score-item border border-warning text-warning"><i class="bi bi-coin"></i> <span id="game-score">${this.score}</span></div>
        <div class="score-item border border-info text-info"><i class="bi bi-mortarboard-fill"></i> <span id="game-knowledge">${this.xp}</span> XP</div>
        <div class="score-item border border-danger text-danger" id="combo-display" style="opacity: ${this.combo > 1 ? 1 : 0.5}"><i class="bi bi-fire"></i> x${1 + (this.combo * 0.1).toFixed(1)}</div>
        <div class="score-item border border-secondary text-white small">${this.domain ? this.domain.toUpperCase() : 'LOADING...'}</div>
      </div>
      
      <div class="board-container" id="game-board">
        <!-- Center Hub -->
        <div class="board-center text-center">
          ${isLoading ? 
            `<div class="spinner-border text-primary mb-3" role="status"></div>
             <h4 class="animate-pulse">Designing "${this.domain}"...</h4>
             <p class="small text-muted">Generating tiles, rules, and economy...</p>` 
            : 
            `<h2 class="text-white mb-2" style="text-shadow:0 0 10px white">${this.domain}</h2>
             <div class="small text-white-50 mb-4">STRATEGY EDITION</div>
             <div id="dice-display" class="mb-3"><i class="bi bi-dice-6"></i></div>
             <div class="d-flex gap-2 justify-content-center">
                  <button id="roll-btn" class="btn btn-primary btn-lg px-4 shadow-lg">ROLL</button>
                  <button id="shop-btn" class="btn btn-warning btn-lg px-3 shadow-lg"><i class="bi bi-shop"></i></button>
             </div>
             <p class="mt-3 text-white-50 small" id="game-log">Press Roll to start!</p>`
          }
        </div>
      </div>

      <!-- Question Modal -->
      <div class="game-modal-overlay" id="question-modal-overlay">
        <div class="game-modal">
          <div class="modal-header d-flex justify-content-between">
            <h3 id="modal-title" class="text-primary">Challenge</h3>
            <span class="badge bg-dark border" id="modal-reward">Reward: 100</span>
          </div>
          <div class="modal-body mt-3">
            <p id="modal-question" class="fs-5 mb-4">...</p>
            <div id="modal-options" class="modal-options w-100"></div>
            <div id="modal-feedback" class="mt-3 d-none"></div>
          </div>
          <div class="modal-footer mt-4 text-end">
            <button class="btn btn-light px-4 d-none" id="modal-close-btn">Continue</button>
          </div>
        </div>
      </div>
    `;

    // Render Tiles Skeleton
    const board = this.container.querySelector('#game-board');
    for (let i = 0; i < 6; i++) this.createTileDOM(i, 1, i + 1, board);
    for (let i = 0; i < 4; i++) this.createTileDOM(6 + i, i + 2, 6, board);
    for (let i = 0; i < 6; i++) this.createTileDOM(10 + i, 6, 6 - i, board);
    for (let i = 0; i < 4; i++) this.createTileDOM(16 + i, 6 - (i + 1), 1, board);

    // Initial Token
    this.token = document.createElement('div');
    this.token.className = 'player-token';
    board.appendChild(this.token);
    this.moveTokenVisual(0);

    if (!isLoading) {
      this.attachEvents();
    }
  }

  createTileDOM(index, row, col, parent) {
    const el = document.createElement('div');
    el.className = 'tile';
    el.style.gridRow = row;
    el.style.gridColumn = col;
    el.dataset.index = index;
    el.innerHTML = `<span class="spinner-grow spinner-grow-sm text-secondary" style="--bs-spinner-width: 0.5rem; --bs-spinner-height: 0.5rem;"></span>`;
    this.tiles[index] = { element: el, type: 'loading', name: '...' };
    parent.appendChild(el);
  }

  moveTokenVisual(index) {
    const tile = this.tiles[index].element;
    const boardRect = this.container.querySelector('#game-board').getBoundingClientRect();
    const rect = tile.getBoundingClientRect();
    
    // Calculate relative position within the board container
    const top = rect.top - boardRect.top + rect.height / 2;
    const left = rect.left - boardRect.left + rect.width / 2;
    
    this.token.style.top = `${top}px`;
    this.token.style.left = `${left}px`;
    
    document.querySelectorAll('.tile').forEach(t => t.classList.remove('player-here'));
    tile.classList.add('player-here');
  }

  async generateBoardContent(domain) {
    this.setTile(0, "START", "flag-fill", "corner");
    this.setTile(5, "BREAK", "cup-hot-fill", "corner");
    this.setTile(10, "BONUS", "star-fill", "corner");
    this.setTile(15, "RISK", "exclamation-diamond-fill", "corner");

    try {
      this.log(`Consulting AI Advisor about "${domain}"...`);

      const prompt = `You are a game designer. Generate 20 distinct, short board game tile names (1-3 words max) for the domain: "${domain}".
      Examples (if domain was 'Physics'): ["Gravity", "Inertia", "Friction", "Quantum State", "Relativity", "Force", "Energy", "Matter", "Dark Matter", "String Theory", "Thermodynamics", "Entrophy", "Velocity", "Mass", "Atom", "Cosmos"].
      Examples (if domain was 'History'): ["Ancient Rome", "The Crusades", "Industrial Revolution", "Cold War", "Renaissance", "Silk Road", "Feudalism", "Democracy", "Empire", "Colonialism"].
      
      Return strictly a JSON list of strings. Do not use Markdown.`;
      
      let items = [];

      try {
        const responseStream = await this.askLLM([{role: 'user', content: prompt}]);
        let fullText = "";
        for await (const chunk of responseStream) fullText += chunk;
        
        console.log("Board Generation Output:", fullText);
        items = parseRelaxedJSON(fullText);

        if (!Array.isArray(items)) throw new Error("Output is not an array");
      } catch (e) {
        console.error("LLM Generation failed", e);
        this.log(`Generation failed: ${e.message}. Using placeholders.`);
        items = Array(16).fill(null).map((_, i) => `${domain} Concept ${i + 1}`);
      }
      
      if (!items || items.length === 0) {
           items = Array(16).fill(null).map((_, i) => `${domain} Concept ${i + 1}`);
      }
      
      while (items.length < 16) {
          items = items.concat(items);
      }
      items = items.slice(0, 16);

      let itemIdx = 0;
      for (let i = 0; i < 20; i++) {
        if (i % 5 === 0) continue; 
        const topic = items[itemIdx % items.length];
        this.setTile(i, topic, "journal-album", "property", topic);
        itemIdx++;
      }
      
      this.container.querySelector('.board-center').innerHTML = `
             <h2 class="text-white mb-2" style="text-shadow:0 0 10px white; text-transform: capitalize;">${domain}</h2>
             <div class="small text-white-50 mb-4">STRATEGY EDITION</div>
             <div id="dice-display" class="mb-3"><i class="bi bi-dice-6"></i></div>
             <div class="d-flex gap-2 justify-content-center">
                  <button id="roll-btn" class="btn btn-primary btn-lg px-4 shadow-lg">ROLL</button>
                  <button id="shop-btn" class="btn btn-warning btn-lg px-3 shadow-lg"><i class="bi bi-shop"></i></button>
             </div>
             <p class="mt-3 text-white-50 small" id="game-log">Press Roll to start!</p>
      `;
      this.attachEvents();

    } catch (e) {
      console.error(e);
      this.renderSetup(); 
    }
  }

  setTile(index, name, icon, type, metadata = null) {
    const t = this.tiles[index];
    t.name = name;
    t.type = type;
    t.metadata = metadata;
    t.element.innerHTML = `<i class="bi bi-${icon} tile-icon"></i><div style="line-height:1.1">${name}</div>`;
    if (type === 'corner') {
      t.element.classList.add('corner');
    } else {
      t.element.classList.add('property');
    }
  }

  renderShop() {
    this.openModal("Item Shop");
    const qEl = this.container.querySelector('#modal-question');
    const optsEl = this.container.querySelector('#modal-options');
    const rewardEl = this.container.querySelector('#modal-reward');
    
    rewardEl.textContent = `XP Available: ${this.xp}`;
    qEl.innerHTML = `<p class="mb-3">Spend XP to buy power-ups!</p>`;
    optsEl.innerHTML = '';
    
    const items = [
        { id: 'insurance', name: 'Risk Insurance', icon: 'shield-check', cost: 200, desc: 'Protects against one Risk or Wrong Answer penalty.' },
        { id: 'doubleRoll', name: 'Double Dice', icon: 'dice-6-fill', cost: 100, desc: 'Roll two dice next turn.' },
        { id: 'hint', name: 'Expert Hint', icon: 'lightbulb-fill', cost: 50, desc: 'Removes 2 wrong options in the next question.' }
    ];

    items.forEach(item => {
        const owned = this.inventory[item.id];
        const canBuy = this.xp >= item.cost;
        const btn = document.createElement('button');
        btn.className = `btn w-100 text-start mb-2 p-3 position-relative ${canBuy ? 'btn-outline-warning' : 'btn-outline-secondary'}`;
        btn.style.opacity = canBuy ? '1' : '0.6';
        if (!canBuy) btn.disabled = true;

        btn.innerHTML = `
            <div class="d-flex align-items-center justify-content-between">
                <div>
                    <i class="bi bi-${item.icon} me-2"></i> <strong>${item.name}</strong> <span class="badge bg-secondary ms-2">Own: ${owned}</span>
                </div>
                <div>${item.cost} XP</div>
            </div>
            <div class="small text-white-50 mt-1">${item.desc}</div>
        `;
        
        btn.onclick = () => {
             this.xp -= item.cost;
             this.inventory[item.id]++;
             this.log(`Bought ${item.name}!`);
             this.updateUI();
             this.renderShop(); 
        };
        optsEl.appendChild(btn);
    });

    const closeBtn = this.container.querySelector('#modal-close-btn');
    closeBtn.classList.remove('d-none');
    closeBtn.textContent = "Back to Board";
  }

  attachEvents() {
    const rollBtn = this.container.querySelector('#roll-btn');
    if(rollBtn) rollBtn.onclick = () => this.handleRoll();
    
    const shopBtn = this.container.querySelector('#shop-btn');
    if(shopBtn) shopBtn.onclick = () => this.renderShop();
    
    this.container.querySelector('#modal-close-btn').onclick = () => this.closeModal();
  }

  async handleRoll() {
    this.sounds.playClick();
    if (this.isRolling) return;
    this.isRolling = true;
    
    const btn = this.container.querySelector('#roll-btn');
    if (btn) btn.disabled = true;
    
    const diceDisplay = this.container.querySelector('#dice-display');
    diceDisplay.classList.add('rolling');
    
    let multiplier = 1;
    if (this.inventory.doubleRoll > 0) {
        if (confirm("Use Double Dice?")) {
            multiplier = 2;
            this.inventory.doubleRoll--;
            this.updateUI();
        }
    }
    
    let rolls = 0;
    const interval = setInterval(() => {
      let face = Math.floor(Math.random() * 6) + 1;
      if (multiplier > 1) face = Math.floor(Math.random() * 11) + 2;
      diceDisplay.innerHTML = `<i class="bi bi-dice-${Math.min(6, face)}"></i>`;
      this.sounds.playClick(); // reusable click for roll sound
      rolls++;
      if (rolls > 12) {
        clearInterval(interval);
        const finalRoll = (Math.floor(Math.random() * 6) + 1) * multiplier;
        this.finishRoll(finalRoll);
      }
    }, 80);
  }

  async finishRoll(roll) {
    const diceDisplay = this.container.querySelector('#dice-display');
    diceDisplay.classList.remove('rolling');
    this.isRolling = false;
    
    this.log(`Rolled a ${roll}!`);
    
    for (let i = 0; i < roll; i++) {
        this.playerPosition = (this.playerPosition + 1) % 20;
        this.moveTokenVisual(this.playerPosition);
        await new Promise(r => setTimeout(r, 250));
    }
    
    setTimeout(() => this.handleLanding(), 300);
    
    const btn = this.container.querySelector('#roll-btn');
    if (btn) btn.disabled = false;
  }

  handleLanding() {
    const tile = this.tiles[this.playerPosition];
    this.log(`Landed on ${tile.name}`);
    
    if (tile.type === 'corner') {
      this.handleCorner(tile);
    } else {
      this.sounds.playClick();
      this.askQuestion(tile.metadata);
    }
  }

  handleCorner(tile) {
     if (tile.name === 'START') {
          this.score += 200;
          this.log("Passed Start! +200 Credits");
          this.sounds.playWin();
     } else if (tile.name === 'BONUS') {
          const bonus = Math.floor(Math.random() * 300) + 100;
          this.score += bonus;
          this.log(`Lucky find! +${bonus} Credits`);
          this.sounds.playCorrect();
     } else if (tile.name === 'RISK') {
         const penalty = Math.floor(Math.random() * 200) + 50;
         if (this.inventory.insurance > 0) {
              this.inventory.insurance--;
              this.log(`Insurance Protected you from Market Crash! (-${penalty} Averted)`);
              this.updateUI();
         } else {
            this.score = Math.max(0, this.score - penalty);
            this.log(`Market Crash! -${penalty} Credits`);
         }
     } else {
         this.log("Just resting...");
     }
     this.updateUI();
  }

  async askQuestion(topic) {
    this.openModal(`Topic: ${topic}`);
    const qEl = this.container.querySelector('#modal-question');
    const optsEl = this.container.querySelector('#modal-options');
    
    qEl.innerHTML = `<div class="d-flex align-items-center justify-content-center gap-3">
        <div class="spinner-border text-primary"></div> 
        <div>Consulting the ${this.domain} Expert...</div>
    </div>`;
    optsEl.innerHTML = '';
    
    const prompt = `You are a game engine.
    Topic: "${topic}" inside Domain: "${this.domain}".
    Task: Generate a question. Mix it up: 70% chance MCQ, 30% chance Matching.
    
    CRITICAL: Output valid JSON only.
    
    Format 1 (MCQ):
    {
      "type": "mcq",
      "question": "Question text...",
      "options": ["A", "B", "C", "D"],
      "correctIndex": 0, 
      "explanation": "Why...",
      "reward": 150
    }
    
    Format 2 (Matching):
    {
      "type": "matching",
      "instruction": "Match the terms (Left) to definitions (Right).",
      "pairs": [
         {"left": "Term1", "right": "Def1"},
         {"left": "Term2", "right": "Def2"},
         {"left": "Term3", "right": "Def3"},
         {"left": "Term4", "right": "Def4"}
      ],
      "reward": 300
    }`;
    
    try {
        const responseStream = await this.askLLM([{role: 'user', content: prompt}]);
        let fullText = "";
        for await (const chunk of responseStream) fullText += chunk;
        
        console.log("LLM Raw Output:", fullText); 

        const data = parseRelaxedJSON(fullText);
        this.currentQuestionData = data;
        
        // Handle Matching Type
        if (data.type === 'matching') {
            this.renderMatching(data);
            return;
        }

        // Fallback to MCQ (default)
        // Randomize correct answer position
        if (data.options && Array.isArray(data.options) && typeof data.correctIndex === 'number') {
            const correctOption = data.options[data.correctIndex];
            for (let i = data.options.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [data.options[i], data.options[j]] = [data.options[j], data.options[i]];
            }
            data.correctIndex = data.options.indexOf(correctOption);
        }

        this.container.querySelector('#modal-reward').textContent = `Reward: ${data.reward || 100}`;
        qEl.textContent = data.question;
        optsEl.innerHTML = '';
        
        // Render MCQ options
        if (this.inventory.hint > 0) {
            const hintBtn = document.createElement('button');
            hintBtn.className = "btn btn-sm btn-info mb-3";
            hintBtn.innerHTML = `<i class="bi bi-lightbulb-fill"></i> Use Hint (${this.inventory.hint} Left)`;
            hintBtn.onclick = () => {
                this.inventory.hint--;
                hintBtn.disabled = true;
                hintBtn.innerHTML = "Hint Used";
                this.applyHint(data.correctIndex);
                this.updateUI();
            };
            optsEl.appendChild(hintBtn);
        }
        
        if (!data.options || !Array.isArray(data.options)) throw new Error("Invalid options format");
        
        data.options.forEach((opt, idx) => {
            const btn = document.createElement('button');
            btn.className = "btn btn-outline-light w-100 text-start mb-2 p-3 position-relative";
            btn.textContent = opt;
            btn.onclick = () => this.handleAnswer(idx, btn);
            optsEl.appendChild(btn);
        });
        
    } catch(e) {
        console.error(e);
        qEl.innerHTML = `<div class="alert alert-danger">
          <strong>Generation Error:</strong> ${e.message}<br>
          <small class="d-block mt-2 text-muted">Try rolling again.</small>
        </div>`;
    }
  }

  renderMatching(data) {
      const qEl = this.container.querySelector('#modal-question');
      const optsEl = this.container.querySelector('#modal-options');
      const rewardEl = this.container.querySelector('#modal-reward');

      rewardEl.textContent = `Reward: ${data.reward || 300}`;
      qEl.textContent = data.instruction || "Match the items!";
      
      // We need to shuffle the right side independently
      const leftItems = data.pairs.map((p, i) => ({ id: i, text: p.left }));
      const rightItems = data.pairs.map((p, i) => ({ id: i, text: p.right }));
      
      // Shuffle right items
      for (let i = rightItems.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [rightItems[i], rightItems[j]] = [rightItems[j], rightItems[i]];
      }

      optsEl.innerHTML = `
        <div class="matching-container">
            <div class="matching-col" id="col-left"></div>
            <div class="matching-col" id="col-right"></div>
        </div>
      `;

      const leftCol = optsEl.querySelector('#col-left');
      const rightCol = optsEl.querySelector('#col-right');

      leftItems.forEach(item => {
          const div = document.createElement('div');
          div.className = 'matching-item';
          div.textContent = item.text;
          div.dataset.id = item.id;
          div.dataset.side = 'left';
          div.onclick = (e) => this.handleMatcher(e.target);
          leftCol.appendChild(div);
      });

      rightItems.forEach(item => {
          const div = document.createElement('div');
          div.className = 'matching-item';
          div.textContent = item.text;
          div.dataset.id = item.id; // Correct ID helps us verify
          div.dataset.side = 'right';
          div.onclick = (e) => this.handleMatcher(e.target);
          rightCol.appendChild(div);
      });
      
      this.matchingState = { selectedLeft: null, matches: 0, total: leftItems.length };
  }

  handleMatcher(el) {
      if (el.classList.contains('matched')) return;
      this.sounds.playClick();
      
      const side = el.dataset.side;
      const id = el.dataset.id;
      
      // Deselect if same check
      if (el.classList.contains('selected')) {
          el.classList.remove('selected');
          if(side === 'left') this.matchingState.selectedLeft = null;
          return;
      }

      // If Left clicked
      if (side === 'left') {
          // Clear prev left selection
          this.container.querySelectorAll('#col-left .matching-item').forEach(d => d.classList.remove('selected'));
          el.classList.add('selected');
          this.matchingState.selectedLeft = el;
      } 
      // If Right clicked
      else {
          if (!this.matchingState.selectedLeft) return; // Must pick left first
          
          const leftEl = this.matchingState.selectedLeft;
          const leftId = leftEl.dataset.id;
          
          if (leftId === id) {
              // Match!
              this.sounds.playCorrect();
              leftEl.classList.remove('selected');
              leftEl.classList.add('matched');
              el.classList.add('matched');
              this.matchingState.selectedLeft = null;
              this.matchingState.matches++;
              
              if (this.matchingState.matches === this.matchingState.total) {
                  // Win
                  setTimeout(() => {
                        this.sounds.playWin();
                        const reward = this.currentQuestionData.reward || 300;
                        this.score += reward;
                        this.xp += 100; // Bonus XP for matching
                        this.container.querySelector('#modal-feedback').innerHTML = `
                            <div class="text-success"><i class="bi bi-check-circle-fill"></i> All Matched! +${reward}</div>
                        `;
                        this.container.querySelector('#modal-feedback').classList.remove('d-none');
                        const closeBtn = this.container.querySelector('#modal-close-btn');
                        closeBtn.classList.remove('d-none');
                        this.updateUI();
                  }, 500);
              }
          } else {
              // Wrong
              this.sounds.playWrong();
              el.classList.add('shake');
              leftEl.classList.add('shake');
              setTimeout(() => {
                  el.classList.remove('shake');
                  leftEl.classList.remove('shake', 'selected');
              }, 500);
              this.matchingState.selectedLeft = null;
          }
      }
  }

  handleAnswer(selectedIdx, btn) {
      const data = this.currentQuestionData;
      const feedback = this.container.querySelector('#modal-feedback');
      const allBtns = this.container.querySelectorAll('#modal-options button');
      
      allBtns.forEach(b => b.disabled = true);
      
      if (selectedIdx === data.correctIndex) {
          btn.classList.remove('btn-outline-light');
          btn.classList.add('btn-success');
          
          this.combo++;
          const comboMult = 1 + (this.combo * 0.1);
          const reward = Math.floor((data.reward || 100) * comboMult);
          
          this.score += reward;
          this.xp += 50;
          this.sounds.playCorrect();
          feedback.innerHTML = `<div class="text-success"><i class="bi bi-check-circle-fill"></i> Correct! +${reward} ${this.combo > 1 ? `(Combo x${comboMult.toFixed(1)})` : ''}</div><div class="small text-white-50 mt-1">${data.explanation}</div>`;
      } else {
          btn.classList.remove('btn-outline-light');
          btn.classList.add('btn-danger');
          allBtns[data.correctIndex].classList.remove('btn-outline-light');
          allBtns[data.correctIndex].classList.add('btn-success'); 
          
          let penalty = 50;
          let msg = "Incorrect. -50";
          
          if (this.inventory.insurance > 0) {
              this.inventory.insurance--;
              penalty = 0;
              msg = "Insurance saved you! (-0)";
          }
          
          this.combo = 0;
          this.score = Math.max(0, this.score - penalty);
          this.sounds.playWrong();
          feedback.innerHTML = `<div class="text-danger"><i class="bi bi-x-circle-fill"></i> ${msg}</div><div class="small text-white-50 mt-1">${data.explanation}</div>`;
      }
      
      feedback.classList.remove('d-none');
      this.updateUI();
      
      const closeBtn = this.container.querySelector('#modal-close-btn');
      closeBtn.classList.remove('d-none');
      closeBtn.focus();
  }

  updateUI() {
      const s = this.container.querySelector('#game-score');
      if(s) s.textContent = this.score;
      
      const x = this.container.querySelector('#game-knowledge');
      if(x) x.textContent = this.xp;
      
      const c = this.container.querySelector('#combo-display');
      if(c) {
          c.innerHTML = `<i class="bi bi-fire"></i> x${(1 + this.combo * 0.1).toFixed(1)}`;
          c.style.opacity = this.combo > 0 ? 1 : 0.5;
      }
  }

  log(text) {
      const l = this.container.querySelector('#game-log');
      if(l) l.textContent = text;
  }

  openModal(title) {
      const ol = this.container.querySelector('#question-modal-overlay');
      ol.classList.add('active');
      this.container.querySelector('#modal-title').textContent = title;
      this.container.querySelector('#modal-feedback').classList.add('d-none');
      this.container.querySelector('#modal-close-btn').classList.add('d-none');
  }

  applyHint(correctIdx) {
      const allBtns = this.container.querySelectorAll('#modal-options button.btn-outline-light');
      const wrongIndices = [];
      allBtns.forEach((btn, idx) => {
          if (idx !== correctIdx) wrongIndices.push(idx);
      });
      
      for (let i = 0; i < 2; i++) {
          if (wrongIndices.length === 0) break;
          const rand = Math.floor(Math.random() * wrongIndices.length);
          const removeIdx = wrongIndices[rand];
          allBtns[removeIdx].style.opacity = "0.2";
          allBtns[removeIdx].disabled = true;
          wrongIndices.splice(rand, 1);
      }
  }

  closeModal() {
      this.container.querySelector('#question-modal-overlay').classList.remove('active');
      const closeBtn = this.container.querySelector('#modal-close-btn');
      if(closeBtn) closeBtn.textContent = "Continue";
  }
}

