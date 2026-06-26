/**
 * app.js - Cosmic AI Chatbot (Voyager Console) Core Logic
 */

document.addEventListener('DOMContentLoaded', () => {
    // API key is stored securely as a Netlify environment variable.
    // All AI requests are proxied through /.netlify/functions/chat — never exposed client-side.
    const CHAT_PROXY_URL = "/.netlify/functions/chat";

    // -----------------------------------------------------------------
    // 1. STATE & LOCALSTORAGE MANAGEMENT
    // -----------------------------------------------------------------
    let state = {
        activeView: 'chat',
        soundMuted: false,
        ttsEnabled: false,
        apiModel: 'gemini-2.5-flash',
        pilotCallsign: 'Vanguard-Alpha',
        pilotPasscode: 'admin123',
        pilotAvatar: 'https://images.unsplash.com/photo-1534447677768-be436bb09401?w=150&auto=format&fit=crop&q=80',
        sidebarCollapsed: false,
        isLoggedIn: true,
        currentChatSessionId: null,
        chats: {} // Format: { sessionId: { title, timestamp, messages: [{role, content}] } }
    };

    // Load state from localStorage
    function loadState() {
        const savedState = localStorage.getItem('voyager_console_state');
        if (savedState) {
            try {
                const parsed = JSON.parse(savedState);
                // Remove legacy user-provided API key from loaded state
                if (parsed.apiKey !== undefined) {
                    delete parsed.apiKey;
                }
                state = { ...state, ...parsed };
                if (state.apiKey !== undefined) {
                    delete state.apiKey;
                }
                
                // Migrate deprecated gemini models to stable gemini-2.5-flash (handling old 1.x and 2.0 models)
                let migrated = false;
                if (state.apiModel) {
                    const modelClean = state.apiModel.replace(/^models\//, '');
                    if (
                        modelClean.startsWith('gemini-2.0') ||
                        modelClean.startsWith('gemini-1.5') ||
                        modelClean.startsWith('gemini-1.0') ||
                        modelClean.includes('gemini-1.') ||
                        modelClean.includes('gemini-2.0')
                    ) {
                        state.apiModel = 'gemini-2.5-flash';
                        migrated = true;
                    }
                }
                if (migrated) {
                    saveState();
                }
            } catch (e) {
                console.error("Error loading saved state", e);
            }
        } else {
            // Seed a default chat session
            resetChatSession();
        }

        // Apply audio settings to global soundEffects
        if (window.soundEffects) {
            window.soundEffects.setMute(state.soundMuted);
        }

        // Apply sidebar collapsed state
        const sidebar = document.getElementById('sidebar-panel');
        if (sidebar) {
            if (state.sidebarCollapsed) {
                sidebar.classList.add('collapsed');
            } else {
                sidebar.classList.remove('collapsed');
            }
        }

        // Apply user interface updates
        updateUIForLogin();
        updateSettingsFormValues();
        renderRecentLogs();
        renderChatMessages();
    }

    function saveState() {
        if (state.apiKey !== undefined) {
            delete state.apiKey;
        }
        localStorage.setItem('voyager_console_state', JSON.stringify(state));
    }

    function resetChatSession() {
        const sessionId = 'session_' + Date.now();
        state.currentChatSessionId = sessionId;
        state.chats[sessionId] = {
            title: 'New Exploration',
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            messages: []
        };
        saveState();
    }

    // -----------------------------------------------------------------
    // 2. CANVAS STARFIELD BACKGROUND RENDERER
    // -----------------------------------------------------------------
    const canvas = document.getElementById('starfield');
    const ctx = canvas.getContext('2d');

    let stars = [];
    let comets = [];
    const maxStars = 150;

    function resizeCanvas() {
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
        initStars();
    }

    function initStars() {
        stars = [];
        for (let i = 0; i < maxStars; i++) {
            stars.push({
                x: Math.random() * canvas.width,
                y: Math.random() * canvas.height,
                size: Math.random() * 1.5,
                twinkleSpeed: 0.005 + Math.random() * 0.015,
                brightness: Math.random()
            });
        }
    }

    function drawStars() {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        
        // Twinkling Stars
        ctx.fillStyle = '#ffffff';
        stars.forEach(star => {
            star.brightness += star.twinkleSpeed;
            if (star.brightness > 1 || star.brightness < 0) {
                star.twinkleSpeed = -star.twinkleSpeed;
            }
            ctx.globalAlpha = Math.max(0.1, star.brightness);
            ctx.beginPath();
            ctx.arc(star.x, star.y, star.size, 0, Math.PI * 2);
            ctx.fill();
        });

        // Shooting Stars (Comets)
        ctx.globalAlpha = 1.0;
        if (Math.random() < 0.0015 && comets.length < 2) {
            const isPurple = Math.random() < 0.5;
            comets.push({
                x: Math.random() * canvas.width,
                y: 0,
                dx: (Math.random() * 4) + 2,
                dy: (Math.random() * 4) + 2,
                length: Math.random() * 80 + 40,
                life: 1.0,
                decay: 0.01 + Math.random() * 0.02,
                color: isPurple ? 'rgba(190, 95, 252,' : 'rgba(0, 227, 253,'
            });
        }

        for (let i = comets.length - 1; i >= 0; i--) {
            const comet = comets[i];
            ctx.strokeStyle = `${comet.color} ${comet.life})`;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(comet.x, comet.y);
            ctx.lineTo(comet.x - comet.dx * 8, comet.y - comet.dy * 8);
            ctx.stroke();

            comet.x += comet.dx;
            comet.y += comet.dy;
            comet.life -= comet.decay;

            if (comet.life <= 0 || comet.x > canvas.width || comet.y > canvas.height) {
                comets.splice(i, 1);
            }
        }

        requestAnimationFrame(drawStars);
    }

    window.addEventListener('resize', resizeCanvas);
    resizeCanvas();
    drawStars();

    // -----------------------------------------------------------------
    // 3. ROUTING & VIEW CONTROLLER
    // -----------------------------------------------------------------
    const navLinks = document.querySelectorAll('.nav-link[data-view]');
    const views = document.querySelectorAll('.dashboard-view');

    navLinks.forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            const viewName = link.getAttribute('data-view');
            switchView(viewName);
            
            // Close mobile sidebar if open
            document.getElementById('sidebar-panel').classList.remove('active');
        });
    });

    function switchView(viewName) {
        if (window.soundEffects) window.soundEffects.playTransition();
        state.activeView = viewName;
        saveState();

        // Update nav links active class
        navLinks.forEach(link => {
            if (link.getAttribute('data-view') === viewName) {
                link.classList.add('active');
            } else {
                link.classList.remove('active');
            }
        });

        // Update dashboards visibility
        views.forEach(view => {
            if (view.getAttribute('id') === `view-${viewName}`) {
                view.classList.add('active');
            } else {
                view.classList.remove('active');
            }
        });

        // Special visual initializations per view
        if (viewName === 'planets') {
            renderPlanetsDashboard();
        } else if (viewName === 'satellites') {
            renderSatellitesDashboard();
        } else if (viewName === 'missions') {
            renderMissionsDashboard();
        }
    }

    // Toggle Sidebar (Mobile toggle, Desktop expand/collapse)
    const sidebarPanel = document.getElementById('sidebar-panel');
    document.getElementById('sidebar-toggle-btn').addEventListener('click', () => {
        if (window.soundEffects) window.soundEffects.playClick();
        if (window.innerWidth <= 1024) {
            sidebarPanel.classList.toggle('active');
        } else {
            sidebarPanel.classList.toggle('collapsed');
            state.sidebarCollapsed = sidebarPanel.classList.contains('collapsed');
            saveState();
        }
    });

    // Collapse Sidebar Button (Desktop only, inside sidebar header)
    const btnCollapseSidebar = document.getElementById('btn-collapse-sidebar');
    if (btnCollapseSidebar) {
        btnCollapseSidebar.addEventListener('click', () => {
            if (window.soundEffects) window.soundEffects.playClick();
            sidebarPanel.classList.add('collapsed');
            state.sidebarCollapsed = true;
            saveState();
        });
    }


    // -----------------------------------------------------------------
    // 4. USER AUTHENTICATION & LOGIN FLOW
    // -----------------------------------------------------------------
    const loginModal = document.getElementById('login-modal');
    const settingsModal = document.getElementById('settings-modal');
    const loginForm = document.getElementById('login-form');

    // Click profile/pilot btn
    document.getElementById('header-profile-btn').addEventListener('click', () => {
        if (window.soundEffects) window.soundEffects.playClick();
        if (state.isLoggedIn) {
            updateSettingsFormValues();
            settingsModal.classList.add('active');
        } else {
            loginModal.classList.add('active');
        }
    });

    document.getElementById('sidebar-login-btn').addEventListener('click', (e) => {
        e.preventDefault();
        if (window.soundEffects) window.soundEffects.playClick();
        if (state.isLoggedIn) {
            updateSettingsFormValues();
            settingsModal.classList.add('active');
        } else {
            loginModal.classList.add('active');
        }
    });

    document.getElementById('btn-close-login').addEventListener('click', () => {
        if (window.soundEffects) window.soundEffects.playClick();
        loginModal.classList.remove('active');
    });

    document.getElementById('btn-close-settings').addEventListener('click', () => {
        if (window.soundEffects) window.soundEffects.playClick();
        settingsModal.classList.remove('active');
    });

    loginForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const usernameVal = document.getElementById('login-username').value.trim();
        const passwordVal = document.getElementById('login-password').value;
        if (usernameVal && passwordVal) {
            if (passwordVal === state.pilotPasscode) {
                state.pilotCallsign = usernameVal;
                state.isLoggedIn = true;
                saveState();
                updateUIForLogin();
                loginModal.classList.remove('active');
                if (window.soundEffects) window.soundEffects.playReceive();
            } else {
                if (window.soundEffects) window.soundEffects.playError();
                alert("Passcode verification failed. Entanglement link rejected.");
            }
        }
    });

    document.getElementById('btn-logout').addEventListener('click', () => {
        if (window.soundEffects) window.soundEffects.playClick();
        state.isLoggedIn = false;
        state.pilotCallsign = 'Guest Pilot';
        saveState();
        updateUIForLogin();
        settingsModal.classList.remove('active');
    });

    function updateUIForLogin() {
        const headerAvatar = document.getElementById('header-avatar');
        const sidebarLoginBtnText = document.getElementById('sidebar-login-btn');
        const dashboardUsername = document.getElementById('dashboard-username');
        const dashboardAvatar = document.getElementById('dashboard-avatar');

        if (state.isLoggedIn) {
            headerAvatar.style.opacity = '1';
            sidebarLoginBtnText.innerHTML = `<span class="material-symbols-outlined">account_circle</span>${state.pilotCallsign} Console`;
            dashboardUsername.textContent = state.pilotCallsign;
            
            headerAvatar.src = state.pilotAvatar;
            dashboardAvatar.src = state.pilotAvatar;
        } else {
            headerAvatar.style.opacity = '0.5';
            sidebarLoginBtnText.innerHTML = '<span class="material-symbols-outlined">account_circle</span>Sign In Pilot';
            dashboardUsername.textContent = 'Guest Pilot';
            
            const defaultAvatar = 'https://images.unsplash.com/photo-1534447677768-be436bb09401?w=150&auto=format&fit=crop&q=80';
            headerAvatar.src = defaultAvatar;
            dashboardAvatar.src = defaultAvatar;
        }
    }

    // -----------------------------------------------------------------
    // 5. SETTINGS PANEL LOGIC
    // -----------------------------------------------------------------
    const settingsSaveBtn = document.getElementById('btn-save-settings');
    const ttsCheckbox = document.getElementById('settings-tts');
    const modelSelect = document.getElementById('settings-model');
    const settingsUsernameInput = document.getElementById('settings-username');
    const settingsPasswordInput = document.getElementById('settings-password');
    const avatarOptionsContainer = document.getElementById('avatar-options-container');
    const settingsSoundCheckbox = document.getElementById('settings-sound');

    const preShownAvatars = [
        'https://images.unsplash.com/photo-1534447677768-be436bb09401?w=150&auto=format&fit=crop&q=80', // Astronaut
        'https://images.unsplash.com/photo-1506318137071-a8e063b4bec0?w=150&auto=format&fit=crop&q=80', // Nebula
        'https://images.unsplash.com/photo-1563089145-599997674d42?w=150&auto=format&fit=crop&q=80', // Cyber Operator
        'https://images.unsplash.com/photo-1579783900882-c0d3dad7b119?w=150&auto=format&fit=crop&q=80'  // Stellar Core
    ];

    let selectedAvatarUrl = state.pilotAvatar;

    function renderAvatarOptions() {
        if (!avatarOptionsContainer) return;
        avatarOptionsContainer.innerHTML = '';
        preShownAvatars.forEach(avatarUrl => {
            const opt = document.createElement('div');
            opt.className = 'avatar-option';
            if (avatarUrl === selectedAvatarUrl) {
                opt.classList.add('selected');
            }
            opt.innerHTML = `<img src="${avatarUrl}" alt="Avatar Option">`;
            opt.addEventListener('click', () => {
                if (window.soundEffects) window.soundEffects.playClick();
                selectedAvatarUrl = avatarUrl;
                document.querySelectorAll('.avatar-option').forEach(el => el.classList.remove('selected'));
                opt.classList.add('selected');
            });
            avatarOptionsContainer.appendChild(opt);
        });
    }

    settingsSaveBtn.addEventListener('click', () => {
        state.apiModel = modelSelect.value;
        state.ttsEnabled = ttsCheckbox.checked;

        // Save new settings
        state.pilotCallsign = settingsUsernameInput.value.trim() || state.pilotCallsign;
        state.pilotPasscode = settingsPasswordInput.value || state.pilotPasscode;
        state.pilotAvatar = selectedAvatarUrl;
        state.soundMuted = !settingsSoundCheckbox.checked;

        saveState();

        if (window.soundEffects) {
            window.soundEffects.setMute(state.soundMuted);
        }
        updateAudioToggleIcon();

        updateUIForLogin();
        renderRecentLogs();
        renderChatMessages();

        settingsModal.classList.remove('active');
        if (window.soundEffects) window.soundEffects.playReceive();
    });

    function updateSettingsFormValues() {
        
        // Ensure the selected model is valid and not deprecated
        let selectedModel = state.apiModel || 'gemini-2.5-flash';
        const modelClean = selectedModel.replace(/^models\//, '');
        if (
            modelClean.startsWith('gemini-2.0') ||
            modelClean.startsWith('gemini-1.5') ||
            modelClean.startsWith('gemini-1.0') ||
            modelClean.includes('gemini-1.') ||
            modelClean.includes('gemini-2.0')
        ) {
            selectedModel = 'gemini-2.5-flash';
        }
        
        // Check if the value exists in the dropdown options
        const optionExists = Array.from(modelSelect.options).some(opt => opt.value === selectedModel);
        modelSelect.value = optionExists ? selectedModel : 'gemini-2.5-flash';
        
        ttsCheckbox.checked = state.ttsEnabled || false;

        if (settingsUsernameInput) settingsUsernameInput.value = state.pilotCallsign;
        if (settingsPasswordInput) settingsPasswordInput.value = state.pilotPasscode;
        if (settingsSoundCheckbox) settingsSoundCheckbox.checked = !state.soundMuted;

        selectedAvatarUrl = state.pilotAvatar;
        renderAvatarOptions();
    }

    // Audio volume mute toggle
    const audioToggleBtn = document.getElementById('audio-toggle-btn');
    audioToggleBtn.addEventListener('click', () => {
        state.soundMuted = !state.soundMuted;
        saveState();
        if (window.soundEffects) {
            window.soundEffects.setMute(state.soundMuted);
        }
        updateAudioToggleIcon();
        if (!state.soundMuted && window.soundEffects) {
            window.soundEffects.playClick();
        }
    });

    function updateAudioToggleIcon() {
        const iconSpan = audioToggleBtn.querySelector('.material-symbols-outlined');
        if (state.soundMuted) {
            iconSpan.textContent = 'volume_off';
            audioToggleBtn.style.color = 'var(--outline)';
        } else {
            iconSpan.textContent = 'volume_up';
            audioToggleBtn.style.color = 'var(--secondary)';
        }
    }

    // -----------------------------------------------------------------
    // 6. CHAT LOG HISTORY & LOCAL STORAGE RENDER
    // -----------------------------------------------------------------
    const recentLogsContainer = document.getElementById('recent-logs-list');

    function renderRecentLogs() {
        recentLogsContainer.innerHTML = '';
        const sessions = Object.keys(state.chats).sort((a, b) => b.localeCompare(a));
        
        sessions.slice(0, 5).forEach(sessId => {
            const chat = state.chats[sessId];
            const activeClass = state.currentChatSessionId === sessId ? 'active' : '';
            
            const logLink = document.createElement('a');
            logLink.className = `nav-link ${activeClass}`;
            logLink.href = '#';
            logLink.style.textTransform = 'none';
            logLink.style.letterSpacing = 'normal';
            logLink.style.display = 'flex';
            logLink.style.alignItems = 'center';
            logLink.style.gap = '12px';
            logLink.innerHTML = `
                <span class="material-symbols-outlined" style="font-size:16px; color: var(--secondary); flex-shrink: 0;">rocket_launch</span>
                <div style="display:flex; flex-direction:column; overflow:hidden; text-align:left; flex:1;">
                    <span style="font-size:12px; font-weight:500; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${chat.title}</span>
                    <span style="font-size:9px; color: var(--outline); font-family: monospace;">${chat.timestamp}</span>
                </div>
                <button class="delete-chat-btn" title="Delete Log" style="border: none; background: transparent; padding: 4px; display: none; align-items: center; justify-content: center; cursor: pointer; border-radius: 4px;">
                    <span class="material-symbols-outlined" style="font-size:16px;">delete</span>
                </button>
            `;
            
            logLink.addEventListener('click', (e) => {
                e.preventDefault();
                selectChatSession(sessId);
            });

            const deleteBtn = logLink.querySelector('.delete-chat-btn');
            if (deleteBtn) {
                deleteBtn.addEventListener('click', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (confirm(`Delete "${chat.title}" exploration log?`)) {
                        deleteChatSession(sessId);
                    }
                });
            }
            
            recentLogsContainer.appendChild(logLink);
        });
    }

    function deleteChatSession(sessId) {
        if (window.soundEffects) window.soundEffects.playClick();
        delete state.chats[sessId];
        
        if (state.currentChatSessionId === sessId) {
            const remaining = Object.keys(state.chats).sort((a, b) => b.localeCompare(a));
            if (remaining.length > 0) {
                state.currentChatSessionId = remaining[0];
            } else {
                resetChatSession();
            }
        }
        
        saveState();
        renderRecentLogs();
        renderChatMessages();
    }

    function selectChatSession(sessId) {
        if (window.soundEffects) window.soundEffects.playClick();
        state.currentChatSessionId = sessId;
        saveState();
        renderRecentLogs();
        renderChatMessages();
    }

    // New Chat Button
    document.getElementById('btn-new-chat').addEventListener('click', () => {
        if (window.soundEffects) window.soundEffects.playClick();
        resetChatSession();
        renderRecentLogs();
        renderChatMessages();
        switchView('chat');
    });

    // Clear All Chats Button
    const btnDeleteAllChats = document.getElementById('btn-delete-all-chats');
    if (btnDeleteAllChats) {
        btnDeleteAllChats.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (confirm("Are you sure you want to delete ALL exploration logs? This cannot be undone.")) {
                if (window.soundEffects) window.soundEffects.playClick();
                state.chats = {};
                resetChatSession();
                saveState();
                renderRecentLogs();
                renderChatMessages();
            }
        });
    }

    // -----------------------------------------------------------------
    // 7. CHAT MESSAGE RENDERING & SUBMIT LOGIC
    // -----------------------------------------------------------------
    const messagesWrapper = document.getElementById('chat-messages-wrapper');
    const welcomeSplash = document.getElementById('welcome-splash');
    const chatInput = document.getElementById('chat-input');
    const sendMsgBtn = document.getElementById('btn-send-message');
    const guardrailToast = document.getElementById('guardrail-toast');

    // Auto-expanding textarea
    chatInput.addEventListener('input', function() {
        this.style.height = 'auto';
        this.style.height = (this.scrollHeight) + 'px';
    });

    function renderChatMessages() {
        messagesWrapper.innerHTML = '';
        const currentChat = state.chats[state.currentChatSessionId];
        
        if (!currentChat || currentChat.messages.length === 0) {
            welcomeSplash.style.display = 'flex';
            return;
        }

        welcomeSplash.style.display = 'none';

        currentChat.messages.forEach(msg => {
            const bubble = document.createElement('div');
            bubble.className = 'message-bubble';
            
            const isAI = msg.role === 'ai';
            const senderClass = isAI ? 'ai' : 'user';
            const senderName = isAI ? 'COSMOS AI' : (state.pilotCallsign || 'Pilot');
            const avatarHtml = isAI 
                ? `<div class="avatar-container ai" style="overflow:hidden; border: 1px solid rgba(0, 227, 253, 0.35);"><img src="Logo.jpeg" style="width:100%; height:100%; object-fit:cover;"/></div>`
                : `<div class="avatar-container user"><img src="${state.pilotAvatar}" style="width:100%; height:100%; border-radius:50%; object-fit:cover;"/></div>`;

            // Simple markdown formatter helper
            const formattedText = formatChatMessageText(msg.content);

            bubble.innerHTML = `
                ${avatarHtml}
                <div class="message-content">
                    <div class="message-sender ${senderClass}">${senderName}</div>
                    <div class="message-text">${formattedText}</div>
                </div>
            `;
            messagesWrapper.appendChild(bubble);
        });

        // Expose renderChatMessages globally for KaTeX onload re-rendering
        window.renderChatMessages = renderChatMessages;

        if (window.renderMathInElement) {
            try {
                window.renderMathInElement(messagesWrapper, {
                    delimiters: [
                        {left: '$$', right: '$$', display: true},
                        {left: '$', right: '$', display: false},
                        {left: '\\(', right: '\\)', display: false},
                        {left: '\\[', right: '\\]', display: true}
                    ],
                    throwOnError: false
                });
            } catch (e) {
                console.error("KaTeX rendering failed:", e);
            }
        }

        // Scroll container to bottom
        const container = document.getElementById('chat-messages-container');
        container.scrollTop = container.scrollHeight;
    }

    function formatChatMessageText(text) {
        // Helper to render HTML table from markdown lines
        function renderHTMLTable(rows) {
            if (rows.length < 2) return rows.join('<br>');
            
            // Check if row 1 is a separator
            let isSeparator = rows[1] && rows[1].includes('-') && rows[1].replace(/[|:\-\s\t]/g, '') === '';
            if (!isSeparator && rows.length === 2) {
                return rows.join('<br>');
            }
            
            let headerRow = rows[0];
            let startIdx = 1;
            if (isSeparator) {
                startIdx = 2;
            }
            
            function parseCells(rowStr) {
                let clean = rowStr.replace(/^\|/, '').replace(/\|$/, '');
                let cells = clean.split('|');
                return cells.map(c => c.trim());
            }
            
            let headers = parseCells(headerRow);
            let headerHtml = '<tr>' + headers.map(h => `<th>${h}</th>`).join('') + '</tr>';
            
            let bodyHtml = '';
            for (let i = startIdx; i < rows.length; i++) {
                let cells = parseCells(rows[i]);
                while (cells.length < headers.length) {
                    cells.push('');
                }
                bodyHtml += '<tr>' + cells.map(c => `<td>${c}</td>`).join('') + '</tr>';
            }
            
            return `<div class="table-container"><table><thead>${headerHtml}</thead><tbody>${bodyHtml}</tbody></table></div>`;
        }

        // Safe escaping
        let html = text
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');

        // Check for markdown tables
        let lines = html.split('\n');
        let inTable = false;
        let tableRows = [];
        let newLines = [];
        
        for (let i = 0; i < lines.length; i++) {
            let line = lines[i].trim();
            if (line.startsWith('|') && line.endsWith('|')) {
                if (!inTable) {
                    inTable = true;
                    tableRows = [];
                }
                tableRows.push(line);
            } else {
                if (inTable) {
                    newLines.push(renderHTMLTable(tableRows));
                    inTable = false;
                }
                newLines.push(lines[i]);
            }
        }
        if (inTable) {
            newLines.push(renderHTMLTable(tableRows));
        }
        html = newLines.join('\n');

        // Markdown Code Block
        html = html.replace(/```(\w*)\n([\s\S]*?)```/g, '<pre><code>$2</code></pre>');
        
        // Inline code
        html = html.replace(/`(.*?)`/g, '<code>$1</code>');

        // Markdown Bold & Italics
        html = html.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
        html = html.replace(/\*(.*?)\*/g, '<em>$1</em>');

        // GitHub Alerts
        html = html.replace(/^&gt;[ \t]*\[!NOTE\][ \t]*(.*?)$/gim, '<div class="alert-box note">$1</div>');
        html = html.replace(/^&gt;[ \t]*\[!TIP\][ \t]*(.*?)$/gim, '<div class="alert-box tip">$1</div>');
        html = html.replace(/^&gt;[ \t]*\[!IMPORTANT\][ \t]*(.*?)$/gim, '<div class="alert-box important">$1</div>');
        html = html.replace(/^&gt;[ \t]*\[!WARNING\][ \t]*(.*?)$/gim, '<div class="alert-box warning">$1</div>');
        html = html.replace(/^&gt;[ \t]*\[!CAUTION\][ \t]*(.*?)$/gim, '<div class="alert-box caution">$1</div>');

        // Standard blockquotes
        html = html.replace(/^&gt;[ \t]+(.*?)$/gm, '<blockquote>$1</blockquote>');

        // Headings
        html = html.replace(/^###[ \t]+(.*?)$/gm, '<h3>$1</h3>');
        html = html.replace(/^##[ \t]+(.*?)$/gm, '<h2>$1</h2>');
        html = html.replace(/^#[ \t]+(.*?)$/gm, '<h1>$1</h1>');

        // Bullet Lists
        html = html.replace(/^\*[ \t]+(.*?)$/gm, '<li>$1</li>');
        html = html.replace(/^-[ \t]+(.*?)$/gm, '<li>$1</li>');
        html = html.replace(/(<li>.*?<\/li>)+/g, '<ul>$&</ul>');

        // Numbered Lists
        html = html.replace(/^[0-9]+\.[ \t]+(.*?)$/gm, '<ol-item>$1</ol-item>');
        html = html.replace(/(<ol-item>.*?<\/ol-item>)+/g, '<ol>$&</ol>').replace(/ol-item/g, 'li');

        // Handle paragraphs: replace double newlines with spacing, and remaining single newlines with break
        html = html.replace(/\n\n/g, '<div style="margin-bottom:12px;"></div>');
        html = html.replace(/\n/g, '<br>');
        
        // Clean up unnecessary <br> tags adjacent to block element tags
        html = html.replace(/<br><(ul|ol|li|h1|h2|h3|blockquote|pre|div)/gi, '<$1');
        html = html.replace(/<\/(ul|ol|li|h1|h2|h3|blockquote|pre|div)><br>/gi, '</$1>');

        return html;
    }

    // Space & Math Strict Guardrails Verification
    function passesSpaceGuardrail(query) {
        const queryClean = query.toLowerCase();
        
        // List of math and space science matching stems
        const stems = [
            'space', 'planet', 'orbit', 'star', 'black hole', 'event horizon', 'horizon', 'event', 'galaxy', 'telescope', 'physics', 'math', 
            'gravity', 'speed', 'equation', 'formula', 'velocity', 'voyager', 'mission', 'rover', 
            'mars', 'moon', 'sun', 'jupiter', 'earth', 'saturn', 'neptune', 'uranus', 'mercury', 
            'venus', 'pluto', 'astronomy', 'nasa', 'esa', 'rocket', 'apollo', 'artemis', 'kepler', 
            'newton', 'einstein', 'quantum', 'relativity', 'calculate', 'solve', 'integral', 'derivative', 
            'differential', 'matrix', 'algebra', 'trigonometry', 'geometry', 'astrophysics', 'cosmology', 
            'constellation', 'light year', 'parsec', 'singularity', 'hubble', 'james webb', 'jwst', 
            'spacex', 'satellite', 'telemetry', 'sol', 'trajectory', 'escape velocity', 'vector', 
            'mass', 'radius', 'force', 'acceleration', 'astronomical', 'nebula', 'supernova', 'comet', 
            'asteroid', 'meteor', 'lunar', 'solar', 'eclipse', 'lightspeed', 'warp', 'einstein-podolsky-rosen',
            'schwarzschild', 'hawking', 'hertzsprung-russell', 'redshift', 'blueshift', 'hubble\'s law',
            'pi', 'cosine', 'sine', 'tangent', 'calculus', 'logarithm', 'exponential', 'vector calculus',
            'spacecraft', 'sputnik', 'luna', 'chandrayaan', 'cassini', 'curiosity', 'perseverance', 'navic',
            'cartosat', 'landsat'
        ];

        for (let stem of stems) {
            if (queryClean.includes(stem)) return true;
        }

        // Also check if contains equations or numeric math expressions (e.g. 5+5, derivative of x^2)
        if (/[0-9\+\-\*\/\^\=\(\)]+/.test(queryClean) && queryClean.length < 15) {
            return true;
        }

        return false;
    }

    function triggerGuardrailAlert() {
        if (window.soundEffects) window.soundEffects.playError();
        
        // Show Toast
        guardrailToast.classList.add('active');
        
        // Shake input box
        const inputBox = document.querySelector('.input-box');
        inputBox.style.animation = 'none';
        // force reflow
        inputBox.offsetHeight; 
        inputBox.style.animation = 'micPulse 0.3s ease-in-out 2';

        setTimeout(() => {
            guardrailToast.classList.remove('active');
        }, 5000);
    }

    async function handleSendMessage() {
        const query = chatInput.value.trim();
        if (!query) return;

        // Verify guardrail first!
        if (!passesSpaceGuardrail(query)) {
            triggerGuardrailAlert();
            return;
        }

        if (window.soundEffects) window.soundEffects.playSend();

        // Add user message to state
        const currentChat = state.chats[state.currentChatSessionId];
        currentChat.messages.push({
            role: 'user',
            content: query
        });

        // Set session title to first query if it was named 'New Exploration'
        if (currentChat.title === 'New Exploration') {
            currentChat.title = query.length > 22 ? query.substring(0, 20) + '...' : query;
        }

        chatInput.value = '';
        chatInput.style.height = 'auto';
        
        saveState();
        renderRecentLogs();
        renderChatMessages();

        // Show typing indicator or state
        const aiMessageIndex = currentChat.messages.length;
        currentChat.messages.push({
            role: 'ai',
            content: 'Establishing entanglement connection to sensor telemetry...'
        });
        renderChatMessages();

        // Get Response
        let responseText = '';
        try {
            responseText = await callGeminiAPI(query);
        } catch (e) {
            responseText = `**Link Error:** Failed to establish transmission down-link. Reason: ${e.message}`;
        }

        // Replace typing response with real response
        currentChat.messages[aiMessageIndex].content = responseText;
        saveState();
        renderChatMessages();
        renderRecentLogs();

        if (window.soundEffects) window.soundEffects.playReceive();

        // Speech output if TTS is active
        if (state.ttsEnabled) {
            speakText(responseText);
        }
    }

    sendMsgBtn.addEventListener('click', handleSendMessage);
    chatInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleSendMessage();
        }
    });

    // Bento grids suggestions click
    const bentoCards = document.querySelectorAll('.bento-card');
    bentoCards.forEach(card => {
        card.addEventListener('click', () => {
            const promptText = card.getAttribute('data-prompt');
            chatInput.value = promptText;
            chatInput.focus();
            if (window.soundEffects) window.soundEffects.playClick();
            // trigger auto expand
            chatInput.style.height = 'auto';
            chatInput.style.height = (chatInput.scrollHeight) + 'px';
        });
    });

    // -----------------------------------------------------------------
    // 8. AI API INTEGRATION (via secure Netlify serverless proxy)
    // -----------------------------------------------------------------
    async function callGeminiAPI(query) {
        let model = state.apiModel || 'gemini-2.5-flash';
        const modelClean = model.replace(/^models\//, '');
        
        let openRouterModel = 'google/gemini-2.5-flash';
        if (modelClean === 'gemini-2.5-flash-lite') {
            openRouterModel = 'google/gemini-2.5-flash-lite';
        } else if (modelClean === 'gemini-2.5-pro') {
            openRouterModel = 'google/gemini-2.5-pro';
        } else if (
            modelClean.startsWith('gemini-2.0') ||
            modelClean.startsWith('gemini-1.5') ||
            modelClean.startsWith('gemini-1.0') ||
            modelClean.includes('gemini-1.') ||
            modelClean.includes('gemini-2.0')
        ) {
            openRouterModel = 'google/gemini-2.5-flash';
        } else {
            openRouterModel = `google/${modelClean}`;
        }

        const systemInstructions = 
            "You are the COSMOS Console Deep Space AI. You are a highly professional cosmic assistant " +
            "answering mathematical, physics, and astronomical queries. You are STRICTLY prohibited from answering " +
            "questions that are not related to space science, mathematics, telemetry, physics, or cosmology. " +
            "If a user asks anything unrelated to space science or math, politely intercept the query and state: " +
            "'COSMOS console guardrails: This terminal strictly operates on space science and mathematical physics telemetry.' " +
            "Format your answers with detailed physical indices, math symbols (using standard Markdown/HTML format), and clean code structures.";

        const requestBody = {
            model: openRouterModel,
            messages: [
                {
                    role: "system",
                    content: systemInstructions
                },
                {
                    role: "user",
                    content: query
                }
            ],
            temperature: 0.2,
            max_tokens: 1024
        };

        // Route through the secure Netlify serverless proxy (key never leaves the server)
        const response = await fetch(CHAT_PROXY_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(requestBody)
        });

        if (!response.ok) {
            let errorMsg = `HTTP ${response.status} ${response.statusText}`;
            try {
                const errData = await response.json();
                errorMsg = errData.error?.message || errorMsg;
            } catch (e) {}
            throw new Error(errorMsg);
        }

        const data = await response.json();
        return data.choices?.[0]?.message?.content || 'No telemetry packet returned.';
    }

    // -----------------------------------------------------------------
    // 9. LOCAL SPACE AI SIMULATOR ENGINE (FALLBACK MODE)
    // -----------------------------------------------------------------
    function getLocalSimulationResponse(query) {
        return new Promise((resolve) => {
            setTimeout(() => {
                const queryClean = query.toLowerCase();
                
                // Black hole query responses
                if (queryClean.includes('black hole') || queryClean.includes('event horizon') || queryClean.includes('singularity')) {
                    resolve(
                        "### Telemetry Report: Singularity Physics\n\n" +
                        "A **black hole** is an astronomical region of spacetime exhibiting gravitational acceleration so strong that nothing—no particles or electromagnetic radiation—can escape.\n\n" +
                        "**Key Constants & Math:**\n" +
                        "- **Schwarzschild Radius ($R_s$):** The boundary of the event horizon.\n" +
                        "  $$R_s = \\frac{2GM}{c^2}$$\n" +
                        "  Where $G = 6.674\\times 10^{-11} \\text{ m}^3\\text{kg}^{-1}\\text{s}^{-2}$, $M$ is black hole mass, and $c = 3\\times 10^8 \\text{ m/s}$.\n\n" +
                        "- **Hawking Temperature ($T_H$):** Quantum thermodynamic emission from the horizon.\n" +
                        "  $$T_H = \\frac{\\hbar c^3}{8\\pi G M k_B}$$\n\n" +
                        "**Observation:** Currently observing **Cygnus X-1**, a stellar-mass black hole. Calculated accretion disk velocity exceeds $800 \\text{ km/s}$."
                    );
                    return;
                }

                // Voyager Missions query responses
                if (queryClean.includes('voyager') || queryClean.includes('mission') || queryClean.includes('rover')) {
                    resolve(
                        "### Mission Status: Deep Space Interstellar Explorers\n\n" +
                        "Voyager 1 and Voyager 2 were launched in 1977 by NASA. Both are currently cruising in **interstellar space**, transmitting plasma science matrices back via the Deep Space Network.\n\n" +
                        "**Telemetry Matrix:**\n" +
                        "1. **Voyager 1:**\n" +
                        "   - Distance: $\\approx 162.4 \\text{ AU}$ from Earth.\n" +
                        "   - Velocity: $\\approx 17 \\text{ km/s}$ relative to the Sun.\n" +
                        "   - Signal Round Trip: $\\approx 45.2 \\text{ hours}$.\n" +
                        "2. **Voyager 2:**\n" +
                        "   - Distance: $\\approx 136.1 \\text{ AU}$ from Earth.\n" +
                        "   - Velocity: $\\approx 15.4 \\text{ km/s}$.\n\n" +
                        "**Golden Record:** Contains Earth sound coordinates and chemical structures mapped in binary indices."
                    );
                    return;
                }

                // Orbital mechanics responses
                if (queryClean.includes('orbital') || queryClean.includes('orbit') || queryClean.includes('telemetry') || queryClean.includes('satellite')) {
                    resolve(
                        "### Keplerian Telemetry Analysis\n\n" +
                        "Orbital mechanics is governed by **Newton's Law of Universal Gravitation** and **Kepler's Laws of Planetary Motion**.\n\n" +
                        "**Keplerian Equation Matrices:**\n" +
                        "- **Orbital Speed ($v$):** Required speed for a circular trajectory.\n" +
                        "  $$v = \\sqrt{\\frac{GM}{r}}$$\n" +
                        "- **Orbital Period ($T$):** Total duration for a full revolution.\n" +
                        "  $$T = 2\\pi \\sqrt{\\frac{r^3}{GM}}$$\n" +
                        "- **Vis-Viva Equation:** General speed on an elliptical trajectory.\n" +
                        "  $$v^2 = GM \\left(\\frac{2}{r} - \\frac{1}{a}\\right)$$"
                    );
                    return;
                }

                // Planet query responses
                if (queryClean.includes('planet') || queryClean.includes('jupiter') || queryClean.includes('mars') || queryClean.includes('earth') || queryClean.includes('saturn')) {
                    resolve(
                        "### Solar System Planetary Report\n\n" +
                        "The solar system consists of 8 major planetary bodies, divided into inner terrestrial cores and outer gas giants.\n\n" +
                        "**Selected Comparison Telemetry:**\n" +
                        "- **Jupiter:** $M = 1.898 \\times 10^{27} \\text{ kg}$ (318 Earth masses). Mean radius $71,492 \\text{ km}$. Gravity $24.79 \\text{ m/s}^2$.\n" +
                        "- **Earth:** $M = 5.972 \\times 10^{24} \\text{ kg}$. Gravity $9.81 \\text{ m/s}^2$.\n" +
                        "- **Mars:** $M = 6.390 \\times 10^{23} \\text{ kg}$. Gravity $3.71 \\text{ m/s}^2$.\n\n" +
                        "*(Select the **Planets Explorer** dashboard in the sidebar for full details).* "
                    );
                    return;
                }

                // Math query responses
                if (queryClean.includes('calculate') || queryClean.includes('solve') || queryClean.includes('equation') || queryClean.includes('derivative') || queryClean.includes('integral') || queryClean.includes('matrix')) {
                    resolve(
                        "### Mathematical Telemetry Processor\n\n" +
                        "Mathematical vector calculations are core to orbital telemetry plotting.\n\n" +
                        "**Stellar Core Integration Example:**\n" +
                        "The volume integral of a spherical body with radius $R$ is formulated as:\n" +
                        "$$V = \\int_{0}^{2\\pi} \\int_{0}^{\\pi} \\int_{0}^{R} r^2 \\sin(\\theta) \\, dr \\, d\\theta \\, d\\phi = \\frac{4}{3}\\pi R^3$$\n\n" +
                        "Please provide your specific mathematical matrix parameters (e.g. matrix vectors, calculus derivatives, or orbit geometry coordinates) for immediate calculation."
                    );
                    return;
                }

                // Default cosmic response
                resolve(
                    "### Telemetry Down-link Synchronized\n\n" +
                    "Scanning deep space arrays for: **" + query + "**.\n\n" +
                    "Stellar vectors and mathematical grids indicate standard cosmic parameters in this sector. However, dynamic AI synthesis is running in offline mode. \n\n" +
                    "> [!TIP]\n" +
                    "> To activate real-time deep reasoning and dynamic Gemini intelligence, input your Gemini API Key in the **System Settings** panel (accessible via the gear icon in the top header)."
                );
            }, 1000);
        });
    }

    // -----------------------------------------------------------------
    // 10. TEXT-TO-SPEECH (TTS) READBACK SYSTEM
    // -----------------------------------------------------------------
    function speakText(text) {
        if (!window.speechSynthesis) return;
        
        // Stop any current speaking
        window.speechSynthesis.cancel();

        // Strip markdown syntax for natural voice readout
        const cleanText = text
            .replace(/\*\*|`|_|#|> \[!.*\]/g, '')
            .replace(/\$\$[\s\S]*?\$\$/g, ' equation ')
            .replace(/\$([\s\S]*?)\$/g, '$1')
            .substring(0, 300); // Truncate so it doesn't speak forever

        const utterance = new SpeechSynthesisUtterance(cleanText);
        utterance.rate = 1.05; // Slightly faster for robotic feel
        utterance.pitch = 0.95; // Lower pitch for sci-fi console computer effect

        // Try to find a synthetic/space sounding English voice
        const voices = window.speechSynthesis.getVoices();
        const robotVoice = voices.find(voice => 
            voice.name.includes('Google US English') || 
            voice.name.includes('Microsoft Zira') || 
            voice.name.includes('Natural')
        );
        if (robotVoice) {
            utterance.voice = robotVoice;
        }

        window.speechSynthesis.speak(utterance);
    }

    // -----------------------------------------------------------------
    // 11. SPEECH-TO-TEXT (STT) VOICE DICTATION
    // -----------------------------------------------------------------
    const micBtn = document.getElementById('mic-btn');
    let recognition = null;
    let isListening = false;

    function initSpeechRecognition() {
        const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SpeechRecognition) {
            micBtn.style.display = 'none';
            return;
        }
        
        recognition = new SpeechRecognition();
        recognition.continuous = false;
        recognition.interimResults = false;
        recognition.lang = 'en-US';

        recognition.onstart = () => {
            isListening = true;
            micBtn.classList.add('active');
            chatInput.placeholder = "Listening to voice coordinates...";
            if (window.soundEffects) window.soundEffects.playClick();
        };

        recognition.onend = () => {
            isListening = false;
            micBtn.classList.remove('active');
            chatInput.placeholder = "Ask anything about space physics or math...";
        };

        recognition.onerror = (e) => {
            console.error("Speech Recognition Error", e);
            isListening = false;
            micBtn.classList.remove('active');
            if (window.soundEffects) window.soundEffects.playError();
        };

        recognition.onresult = (e) => {
            const transcript = e.results[0][0].transcript;
            chatInput.value = transcript;
            chatInput.focus();
            // trigger auto expand
            chatInput.style.height = 'auto';
            chatInput.style.height = (chatInput.scrollHeight) + 'px';
            if (window.soundEffects) window.soundEffects.playReceive();
        };
    }

    if (micBtn) {
        micBtn.addEventListener('click', () => {
            if (!recognition) initSpeechRecognition();
            if (!recognition) return;

            if (isListening) {
                recognition.stop();
            } else {
                recognition.start();
            }
        });
    }

    // Check support and initialize Speech Recognition immediately on load
    initSpeechRecognition();

    // -----------------------------------------------------------------
    // 12. DYNAMIC PLANETS EXPLORER DATA
    // -----------------------------------------------------------------
    const planetsData = [
        {
            name: 'Mercury',
            image: 'Planet/Mercury.jpeg',
            mass: '3.3011 × 10²³ kg',
            gravity: '3.7 m/s²',
            dist: '0.39 AU',
            temp: '167 °C',
            dayLength: '58d 15h',
            history: 'Named after the Roman messenger god due to its rapid orbit around the Sun. Explored by NASA\'s Mariner 10 and MESSENGER missions, which revealed a heavily cratered surface and a surprisingly active interior.',
            atmosphere: 'Extremely thin exosphere composed primarily of oxygen, sodium, hydrogen, helium, and potassium. Lacks a substantial atmosphere to trap heat or block meteoroids.',
            funFact: 'Despite being closest to the Sun, Venus is hotter than Mercury because Mercury has no atmosphere to trap heat, resulting in extreme temperature swings from -173 °C to 427 °C.'
        },
        {
            name: 'Venus',
            image: 'Planet/Venus.jpeg',
            mass: '4.8675 × 10²⁴ kg',
            gravity: '8.87 m/s²',
            dist: '0.72 AU',
            temp: '464 °C',
            dayLength: '116d 18h',
            history: 'Named after the Roman goddess of love and beauty. Historically referred to as Earth\'s twin due to similar size and density, it was first mapped in detail by the Magellan probe using radar.',
            atmosphere: 'Extremely dense atmosphere composed of 96.5% carbon dioxide, with heavy clouds of sulfuric acid. The atmospheric pressure at the surface is 92 times that of Earth.',
            funFact: 'Venus rotates in retrograde (clockwise), meaning the sun rises in the west. Furthermore, a day on Venus (rotation period) is longer than a year on Venus (orbital period).'
        },
        {
            name: 'Earth',
            image: 'Planet/Earth.jpeg',
            mass: '5.972 × 10²⁴ kg',
            gravity: '9.81 m/s²',
            dist: '1.0 AU',
            temp: '15 °C',
            dayLength: '24h',
            history: 'The only planetary body known to support life, Earth formed approximately 4.5 billion years ago. The oceans, which cover about 70.8% of the surface, play a critical role in regulating climate.',
            atmosphere: 'Rich in nitrogen (78%) and oxygen (21%), with trace gases. This atmosphere shields the surface from harmful solar radiation and maintains temperature stabilities.',
            funFact: 'Earth is not a perfect sphere; its rotation causes it to bulge at the equator by about 43 kilometers, forming an oblate spheroid shape.'
        },
        {
            name: 'Moon',
            image: 'Planet/Moon.jpeg',
            mass: '7.342 × 10²² kg',
            gravity: '1.62 m/s²',
            dist: '384,400 km',
            temp: '-20 °C',
            dayLength: '29.5 Earth days',
            history: 'Earth\'s only natural satellite, believed to have formed from debris left after a giant collision between proto-Earth and a Mars-sized planet named Theia. Neil Armstrong and Buzz Aldrin were the first humans to land on it in 1969.',
            atmosphere: 'Practically a vacuum, with an extremely thin exosphere consisting of helium, neon, and argon. There is no atmospheric protection against meteoroids or cosmic rays.',
            funFact: 'The Moon is tidally locked to Earth, meaning we only ever see the same side. It is also drifting away from Earth at a rate of roughly 3.8 cm per year.'
        },
        {
            name: 'Mars',
            image: 'Planet/Mars.jpeg',
            mass: '6.39 × 10²³ kg',
            gravity: '3.71 m/s²',
            dist: '1.52 AU',
            temp: '-62 °C',
            dayLength: '24h 37m',
            history: 'Named after the Roman god of war. It is known as the Red Planet due to iron oxide deposits on its surface. Mars is the most explored body in the solar system, hosted by rovers like Curiosity and Perseverance.',
            atmosphere: 'Very thin atmosphere composed of 95% carbon dioxide, with trace nitrogen and argon. It lacks the thickness to prevent heat from escaping.',
            funFact: 'Mars is home to Olympus Mons, the largest volcano in the Solar System, which stands three times taller than Mount Everest, and Valles Marineris, a massive canyon system.'
        },
        {
            name: 'Jupiter',
            image: 'Planet/Jupiter.jpeg',
            mass: '1.898 × 10²⁷ kg',
            gravity: '24.79 m/s²',
            dist: '5.20 AU',
            temp: '-108 °C',
            dayLength: '9h 56m',
            history: 'The largest planet in our solar system, named after the king of Roman gods. Visited by NASA\'s Pioneer, Voyager, Galileo, and Juno spacecraft, which revealed complex storm structures in its outer clouds.',
            atmosphere: 'A gas giant composed primarily of hydrogen and helium, matching stellar compositions. It has no solid surface; pressure increases towards a dense core.',
            funFact: 'Jupiter\'s Great Red Spot is a giant anticyclonic storm larger than Earth that has been active for over 300 years. The planet also has 95 known moons, including massive Ganymede.'
        },
        {
            name: 'Saturn',
            image: 'Planet/Saturn.jpeg',
            mass: '5.683 × 10²⁶ kg',
            gravity: '10.44 m/s²',
            dist: '9.58 AU',
            temp: '-139 °C',
            dayLength: '10h 42m',
            history: 'Famous for its complex, extensive ring system, Saturn is named after the Roman god of agriculture. The Cassini-Huygens mission explored the system for over 13 years, landing a probe on Titan.',
            atmosphere: 'Mostly hydrogen and helium gas, with traces of methane, ammonia, and ethane. Winds in the upper atmosphere can reach 1,800 km/h.',
            funFact: 'Saturn\'s ring system is incredibly wide (282,000 km) but is paper-thin, averaging only 10 meters in thickness. Saturn also has the lowest density of any planet; it would float in water!'
        },
        {
            name: 'Uranus',
            image: 'Planet/Uranus.jpeg',
            mass: '8.681 × 10²⁵ kg',
            gravity: '8.69 m/s²',
            dist: '19.2 AU',
            temp: '-197 °C',
            dayLength: '17h 14m',
            history: 'Discovered in 1781 by William Herschel, it was the first planet discovered with a telescope. Named after the Greek sky deity, it was visited by Voyager 2 in 1986.',
            atmosphere: 'An ice giant composed of water, ammonia, and methane ices over a rocky core. Methane in the upper atmosphere absorbs red light, giving the planet its signature aquamarine color.',
            funFact: 'Uranus has an extreme axial tilt of 97.8 degrees, meaning it rotates on its side. This tilt causes 21-year-long days and nights where poles face directly into the sun.'
        },
        {
            name: 'Neptune',
            image: 'Planet/Neptune.jpeg',
            mass: '1.024 × 10²⁶ kg',
            gravity: '11.15 m/s²',
            dist: '30.05 AU',
            temp: '-201 °C',
            dayLength: '16h 6m',
            history: 'Neptune was the first planet located through mathematical predictions rather than direct observation, discovered in 1846. Named after the Roman sea god, Voyager 2 remains its only visitor.',
            atmosphere: 'Ice giant containing hydrogen, helium, and methane. It exhibits a deep blue color and hosts extreme weather systems, including dark spots resembling storm vortexes.',
            funFact: 'Neptune has the strongest winds in the solar system, reaching supersonic speeds of up to 2,100 km/h. It takes Neptune 165 Earth years to complete one orbit around the sun.'
        }
    ];

    function renderPlanetsDashboard() {
        const grid = document.getElementById('planets-grid');
        grid.innerHTML = '';

        planetsData.forEach(planet => {
            const card = document.createElement('div');
            card.className = 'glass-panel planet-card';
            card.innerHTML = `
                <div class="planet-image-container">
                    <img src="${planet.image}" alt="${planet.name}">
                </div>
                <h3 style="text-align:center; font-size:20px; font-weight:700; color:var(--white);">${planet.name}</h3>
                <div style="display:flex; flex-direction:column; gap:6px; margin-top:12px;">
                    <div class="stat-row">
                        <span style="color:var(--outline);">Distance</span>
                        <span class="stat-val">${planet.dist}</span>
                    </div>
                    <div class="stat-row">
                        <span style="color:var(--outline);">Surface Gravity</span>
                        <span class="stat-val">${planet.gravity}</span>
                    </div>
                    <div class="stat-row">
                        <span style="color:var(--outline);">Mean Temp</span>
                        <span class="stat-val">${planet.temp}</span>
                    </div>
                </div>
            `;

            // Hover sound effect
            card.addEventListener('mouseenter', () => {
                if (window.soundEffects) window.soundEffects.playHover();
            });

            // Click to open modal
            card.addEventListener('click', () => {
                openPlanetDetailModal(planet);
            });

            grid.appendChild(card);
        });
    }

    // Modal Control Functions
    const planetDetailModal = document.getElementById('planet-detail-modal');
    const planetDetailContent = document.getElementById('planet-detail-content');
    const closePlanetDetailBtn = document.getElementById('btn-close-planet-detail');

    function openPlanetDetailModal(planet) {
        if (window.soundEffects) window.soundEffects.playClick();
        
        planetDetailContent.innerHTML = `
            <div style="display: flex; gap: 24px; flex-wrap: wrap; text-align: left; margin-top: 10px;">
                <!-- Image -->
                <div style="flex: 1; min-width: 180px; display: flex; align-items: center; justify-content: center;">
                    <div style="width: 180px; height: 180px; border-radius: 50%; overflow: hidden; border: 3px solid var(--primary); box-shadow: 0 0 30px rgba(0, 227, 253, 0.35);">
                        <img src="${planet.image}" style="width: 100%; height: 100%; object-fit: cover;" alt="${planet.name}">
                    </div>
                </div>
                <!-- Core stats -->
                <div style="flex: 1.2; min-width: 220px; display: flex; flex-direction: column; justify-content: center; gap: 10px;">
                    <h2 style="font-size: 32px; font-weight: 700; color: var(--white); margin-bottom: 4px;">${planet.name}</h2>
                    <div style="display: flex; flex-direction: column; gap: 6px;">
                        <div class="stat-row"><span style="color: var(--outline);">Distance</span><span class="stat-val" style="font-weight: 700;">${planet.dist}</span></div>
                        <div class="stat-row"><span style="color: var(--outline);">Mass</span><span class="stat-val" style="font-weight: 700;">${planet.mass}</span></div>
                        <div class="stat-row"><span style="color: var(--outline);">Gravity</span><span class="stat-val" style="font-weight: 700;">${planet.gravity}</span></div>
                        <div class="stat-row"><span style="color: var(--outline);">Temperature</span><span class="stat-val" style="font-weight: 700;">${planet.temp}</span></div>
                        <div class="stat-row"><span style="color: var(--outline);">Day Length</span><span class="stat-val" style="font-weight: 700;">${planet.dayLength}</span></div>
                    </div>
                </div>
            </div>
            
            <div style="border-top: 1px solid rgba(255, 255, 255, 0.08); padding-top: 20px; text-align: left; max-height: 280px; overflow-y: auto; display: flex; flex-direction: column; gap: 16px;" class="custom-scrollbar">
                <div>
                    <h3 style="font-size: 14px; color: var(--primary); text-transform: uppercase; letter-spacing: 0.1em; margin-bottom: 6px;">Cosmic Chronicle</h3>
                    <p style="color: var(--on-surface-variant); font-size: 14px; line-height: 1.6;">${planet.history}</p>
                </div>
                
                <div>
                    <h3 style="font-size: 14px; color: var(--primary); text-transform: uppercase; letter-spacing: 0.1em; margin-bottom: 6px;">Atmosphere & Structure</h3>
                    <p style="color: var(--on-surface-variant); font-size: 14px; line-height: 1.6;">${planet.atmosphere}</p>
                </div>
                
                <div style="background: rgba(0, 227, 253, 0.05); border: 1px solid rgba(0, 227, 253, 0.15); border-radius: 12px; padding: 16px; display: flex; gap: 12px; align-items: start;">
                    <span class="material-symbols-outlined" style="color: var(--primary); font-size: 24px; margin-top: 2px;">info</span>
                    <div>
                        <strong style="color: var(--white); font-size: 13px; display: block; margin-bottom: 4px;">Telemetry Fact</strong>
                        <span style="color: var(--outline); font-size: 13px; line-height: 1.5;">${planet.funFact}</span>
                    </div>
                </div>
            </div>
        `;

        planetDetailModal.classList.add('active');
    }

    function closePlanetDetailModal() {
        if (window.soundEffects) window.soundEffects.playClick();
        planetDetailModal.classList.remove('active');
    }

    closePlanetDetailBtn.addEventListener('click', closePlanetDetailModal);
    planetDetailModal.addEventListener('click', (e) => {
        if (e.target === planetDetailModal) {
            closePlanetDetailModal();
        }
    });

    // -----------------------------------------------------------------
    // 13. DYNAMIC SATELLITES EXPLORER DATA
    // -----------------------------------------------------------------
    const satellitesData = [
        {
            name: 'Sputnik 1',
            image: 'Satellite/Sputnik_1.jpeg',
            launchDate: 'October 4, 1957',
            operator: 'Soviet Union (USSR)',
            orbitType: 'Low Earth Orbit (LEO)',
            status: 'Decayed (Jan 1958)',
            shortDesc: 'The world\'s first artificial satellite, which triggered the global Space Age.',
            purpose: 'To test the feasibility of launching artificial bodies into orbit, verify calculations for atmospheric density via orbital decay, and test radio tracking methods.',
            useCase: 'Transmitted radio tone pulses (the famous "beep-beep") to Earth, providing the first data on ionospheric electron density and satellite orbit mechanics.',
            details: 'Sputnik 1 was a 58 cm polished metal sphere with four external whip antennas. Its launch by the Soviet Union was a pivotal moment in history that shocked Western nations, sparked the intense Space Race, and led to the creation of NASA.'
        },
        {
            name: 'Hubble Space Telescope',
            image: 'Satellite/Hubble_Space_Telescope.jpeg',
            launchDate: 'April 24, 1990',
            operator: 'NASA / ESA',
            orbitType: 'Low Earth Orbit (LEO)',
            status: 'Operational',
            shortDesc: 'One of the most famous space observatories, capturing visible, UV, and near-IR light.',
            purpose: 'To gather clear observations of distant stars, galaxies, nebulae, and planets from outside Earth\'s atmospheric distortion.',
            useCase: 'Has completed over 1.5 million observations, confirming the acceleration of the universe\'s expansion (dark energy) and pinning down the age of the cosmos.',
            details: 'Launched aboard Space Shuttle Discovery, Hubble initially suffered from a spherical aberration in its main mirror. A heroic servicing mission in 1993 installed corrective optics, turning it into one of the most successful scientific instruments in human history.'
        },
        {
            name: 'James Webb Space Telescope',
            image: 'Satellite/James_Webb_Space_Telescope.jpeg',
            launchDate: 'December 25, 2021',
            operator: 'NASA / ESA / CSA',
            orbitType: 'Sun-Earth L2 Lagrange Point',
            status: 'Operational',
            shortDesc: 'The premier space observatory, designed to study the universe in deep infrared.',
            purpose: 'To look back to the birth of the first stars and galaxies, study galaxy assembly over billions of years, and analyze atmospheres of distant exoplanets.',
            useCase: 'Obtains high-resolution infrared spectrums of atmospheric gases on exoplanets, detects early stars shifting into infrared, and maps cosmic structures in detail.',
            details: 'Featuring a 6.5-meter gold-plated primary mirror and a fold-out tennis-court-sized sunshield, JWST operates at L2, 1.5 million kilometers from Earth. It must stay extremely cold (around -223°C) to prevent its own heat from overriding faint deep-space signals.'
        },
        {
            name: 'GPS Block III',
            image: 'Satellite/GPS_Block_III.jpeg',
            launchDate: 'December 23, 2018 (First)',
            operator: 'United States Space Force',
            orbitType: 'Medium Earth Orbit (MEO)',
            status: 'Operational',
            shortDesc: 'The next generation of Global Positioning System navigation satellites.',
            purpose: 'To broadcast advanced navigation signals (GPS) supplying precise three-dimensional position, velocity, and time coordinate vectors worldwide.',
            useCase: 'Coordinates civil mapping networks, commercial aviation routes, global finance timestamps, shipping logistics, and emergency search operations.',
            details: 'Built by Lockheed Martin, GPS III satellites are three times more accurate than older models, have up to eight times better anti-jamming capabilities, and introduce a new civil L1C signal compatible with other global navigation networks like Galileo.'
        },
        {
            name: 'Starlink',
            image: 'Satellite/Starlink.jpeg',
            launchDate: 'May 24, 2019 (First)',
            operator: 'SpaceX',
            orbitType: 'Low Earth Orbit (LEO)',
            status: 'Operational (Constellation)',
            shortDesc: 'Flat-panel telecommunication satellites forming a massive orbital mesh.',
            purpose: 'To provide high-speed, low-latency broadband internet coverage to remote, maritime, rural, and disaster-stricken areas worldwide.',
            useCase: 'Establishes direct cellular and satellite-dish links to local ground stations, supporting latency times under 25ms in regions lacking fiber cables.',
            details: 'Operating at a low altitude (about 550 km), Starlink satellites utilize krypton or argon ion thrusters for orbital maneuvers and coordinate in dense shells. The constellation consists of thousands of small mass-produced units acting as a single grid.'
        },
        {
            name: 'Intelsat I (Early Bird)',
            image: 'Satellite/Intelsat_I.jpeg',
            launchDate: 'April 6, 1965',
            operator: 'Intelsat Consortium',
            orbitType: 'Geostationary Orbit (GEO)',
            status: 'Deactivated (Jan 1969)',
            shortDesc: 'The first commercial active communications satellite placed in geostationary orbit.',
            purpose: 'To establish commercial telephone, television, facsimile, and telegraph linkages across the Atlantic Ocean.',
            useCase: 'Supported the first live transatlantic television transmissions and expanded telephone capacity between Europe and North America from under 100 lines to hundreds.',
            details: 'Nicknamed "Early Bird," this drum-shaped satellite weighed only 34.5 kg and sat 35,786 km above Earth. It demonstrated that geostationary orbit was viable for high-capacity global commercial communication links. It remained operational for nearly four years.'
        },
        {
            name: 'Galileo',
            image: 'Satellite/Galileo.jpeg',
            launchDate: 'October 21, 2011 (First)',
            operator: 'European Union (EUSPA)',
            orbitType: 'Medium Earth Orbit (MEO)',
            status: 'Operational',
            shortDesc: 'Europe\'s global navigation system, providing highly accurate civilian coordinates.',
            purpose: 'To provide an independent, highly precise global positioning service specifically designed for civilian and commercial applications.',
            useCase: 'Enables high-precision maritime navigation, agriculture automation, safety-of-life train/aviation systems, and geo-monitoring.',
            details: 'Galileo uses hydrogen maser atomic clocks that keep time to within one second in three million years. It is compatible with GPS, providing dual-signal safety and accuracy down to centimeter levels in professional search operations.'
        },
        {
            name: 'Landsat 8',
            image: 'Satellite/Landsat_8.jpeg',
            launchDate: 'February 11, 2013',
            operator: 'NASA / USGS',
            orbitType: 'Sun-Synchronous LEO',
            status: 'Operational',
            shortDesc: 'Environmental monitoring satellite archiving global multispectral land imagery.',
            purpose: 'To record high-resolution multispectral imagery of Earth\'s landmasses and coastal zones to track environmental fluctuations.',
            useCase: 'Monitors rates of global deforestation, measures seasonal freshwater volume declines in reservoirs, tracks urban growth, and maps active agricultural crop health.',
            details: 'Equipped with the Operational Land Imager (OLI) and the Thermal Infrared Sensor (TIRS), Landsat 8 sweeps the entire Earth every 16 days. The data it collects is released free of charge, supporting thousands of environment studies and land-planning projects.'
        },
        {
            name: 'NavIC',
            image: 'Satellite/NavIC.jpeg',
            launchDate: 'July 1, 2013 (First)',
            operator: 'ISRO (India)',
            orbitType: 'Geostationary (GEO) & Geosynchronous (GSO)',
            status: 'Operational',
            shortDesc: 'India\'s regional navigation satellite constellation supplying precise timing.',
            purpose: 'To provide absolute position and timing signals over India and areas extending up to 1,500 km around its borders.',
            useCase: 'Assists commercial shipping, fisher warning systems, public vehicle tracking coordinates, disaster alerts, and citizen mapping utilities.',
            details: 'NavIC (Navigation with Indian Constellation) uses a hybrid group of seven satellites. By broadcasting in both L5 and S-band frequencies, it delivers superior accuracy in tropical, dense-canopy environments compared to single-band GPS systems.'
        },
        {
            name: 'Cartosat-3',
            image: 'Satellite/Cartosat-3.jpeg',
            launchDate: 'November 27, 2019',
            operator: 'ISRO (India)',
            orbitType: 'Sun-Synchronous LEO',
            status: 'Operational',
            shortDesc: 'An advanced Indian Earth-observation satellite with sub-meter imaging resolution.',
            purpose: 'To capture high-resolution panchromatic and multispectral maps for urban planning, resource management, and surveillance.',
            useCase: 'Maps rapid infrastructure development, tracks coastal erosion, monitors agricultural land use shifts, and assists in disaster damage assessment.',
            details: 'Cartosat-3 is one of the highest resolution civil imaging satellites in orbit, carrying a panchromatic camera capable of 28 cm spatial resolution. Orbiting at 509 km, it can capture images of small objects on the ground in extreme detail.'
        }
    ];

    function renderSatellitesDashboard() {
        const grid = document.getElementById('satellites-grid');
        if (!grid) return;
        grid.innerHTML = '';

        const searchQuery = document.getElementById('search-satellites') 
            ? document.getElementById('search-satellites').value.toLowerCase() 
            : '';

        const filteredSatellites = satellitesData.filter(sat => {
            return sat.name.toLowerCase().includes(searchQuery) || 
                   sat.shortDesc.toLowerCase().includes(searchQuery) ||
                   sat.operator.toLowerCase().includes(searchQuery) ||
                   sat.orbitType.toLowerCase().includes(searchQuery);
        });

        filteredSatellites.forEach(sat => {
            const card = document.createElement('div');
            card.className = 'glass-panel satellite-card';
            card.innerHTML = `
                <div class="satellite-image-container">
                    <img src="${sat.image}" alt="${sat.name}">
                </div>
                <h3 style="font-size:18px; font-weight:700; color:var(--white); margin-bottom:4px;">${sat.name}</h3>
                <p style="font-size:11px; color:var(--primary); font-family:monospace; text-transform:uppercase; letter-spacing:0.05em; margin-bottom:8px;">${sat.operator}</p>
                <p style="color:var(--outline); font-size:13px; line-height:1.5; flex:1;">${sat.shortDesc}</p>
                <div style="display:flex; flex-direction:column; gap:6px; margin-top:12px; border-top:1px solid rgba(255,255,255,0.05); padding-top:12px;">
                    <div class="stat-row">
                        <span style="color:var(--outline); font-size:12px;">Orbit</span>
                        <span class="stat-val" style="font-size:12px;">${sat.orbitType}</span>
                    </div>
                    <div class="stat-row">
                        <span style="color:var(--outline); font-size:12px;">Launch Date</span>
                        <span class="stat-val" style="font-size:12px;">${sat.launchDate}</span>
                    </div>
                </div>
            `;

            // Hover sound effect
            card.addEventListener('mouseenter', () => {
                if (window.soundEffects) window.soundEffects.playHover();
            });

            // Click to open modal
            card.addEventListener('click', () => {
                openSatelliteDetailModal(sat);
            });

            grid.appendChild(card);
        });
    }

    // Bind Search Input
    const searchSatellitesInput = document.getElementById('search-satellites');
    if (searchSatellitesInput) {
        searchSatellitesInput.addEventListener('input', renderSatellitesDashboard);
    }

    // Modal Control Functions for Satellites
    const satelliteDetailModal = document.getElementById('satellite-detail-modal');
    const satelliteDetailContent = document.getElementById('satellite-detail-content');
    const closeSatelliteDetailBtn = document.getElementById('btn-close-satellite-detail');

    function openSatelliteDetailModal(sat) {
        if (window.soundEffects) window.soundEffects.playClick();
        
        satelliteDetailContent.innerHTML = `
            <div style="display: flex; gap: 24px; flex-wrap: wrap; text-align: left; margin-top: 10px;">
                <!-- Image -->
                <div style="flex: 1.1; min-width: 220px; display: flex; align-items: center; justify-content: center;">
                    <div style="width: 100%; height: 160px; border-radius: 12px; overflow: hidden; border: 2px solid var(--primary); box-shadow: 0 0 30px rgba(0, 227, 253, 0.25);">
                        <img src="${sat.image}" style="width: 100%; height: 100%; object-fit: cover;" alt="${sat.name}">
                    </div>
                </div>
                <!-- Core stats -->
                <div style="flex: 1.2; min-width: 220px; display: flex; flex-direction: column; justify-content: center; gap: 10px;">
                    <h2 style="font-size: 28px; font-weight: 700; color: var(--white); margin-bottom: 2px;">${sat.name}</h2>
                    <div style="display: flex; flex-direction: column; gap: 6px;">
                        <div class="stat-row"><span style="color: var(--outline);">Launch Date</span><span class="stat-val" style="font-weight: 700;">${sat.launchDate}</span></div>
                        <div class="stat-row"><span style="color: var(--outline);">Operator</span><span class="stat-val" style="font-weight: 700;">${sat.operator}</span></div>
                        <div class="stat-row"><span style="color: var(--outline);">Orbit Type</span><span class="stat-val" style="font-weight: 700;">${sat.orbitType}</span></div>
                        <div class="stat-row"><span style="color: var(--outline);">Status</span><span class="stat-val" style="font-weight: 700; color: var(--secondary);">${sat.status}</span></div>
                    </div>
                </div>
            </div>
            
            <div style="border-top: 1px solid rgba(255, 255, 255, 0.08); padding-top: 20px; text-align: left; max-height: 280px; overflow-y: auto; display: flex; flex-direction: column; gap: 16px;" class="custom-scrollbar">
                <div>
                    <h3 style="font-size: 14px; color: var(--primary); text-transform: uppercase; letter-spacing: 0.1em; margin-bottom: 6px;">Mission Purpose</h3>
                    <p style="color: var(--on-surface-variant); font-size: 14px; line-height: 1.6;">${sat.purpose}</p>
                </div>
                
                <div>
                    <h3 style="font-size: 14px; color: var(--primary); text-transform: uppercase; letter-spacing: 0.1em; margin-bottom: 6px;">Primary Use & Utility</h3>
                    <p style="color: var(--on-surface-variant); font-size: 14px; line-height: 1.6;">${sat.useCase}</p>
                </div>
                
                <div>
                    <h3 style="font-size: 14px; color: var(--primary); text-transform: uppercase; letter-spacing: 0.1em; margin-bottom: 6px;">Interstellar Chronicles</h3>
                    <p style="color: var(--on-surface-variant); font-size: 14px; line-height: 1.6;">${sat.details}</p>
                </div>
            </div>
        `;

        satelliteDetailModal.classList.add('active');
    }

    function closeSatelliteDetailModal() {
        if (window.soundEffects) window.soundEffects.playClick();
        satelliteDetailModal.classList.remove('active');
    }

    if (closeSatelliteDetailBtn) {
        closeSatelliteDetailBtn.addEventListener('click', closeSatelliteDetailModal);
    }
    if (satelliteDetailModal) {
        satelliteDetailModal.addEventListener('click', (e) => {
            if (e.target === satelliteDetailModal) {
                closeSatelliteDetailModal();
            }
        });
    }

    // -----------------------------------------------------------------
    // 14. DYNAMIC MISSIONS TIMELINE
    // -----------------------------------------------------------------
    const missionsData = [
        {
            name: 'Sputnik 1',
            video: 'Space Mission/Sputnik_1.mp4',
            launchDate: '1957',
            launchTime: '19:28:34 UTC',
            launchPlace: 'Baikonur Cosmodrome, USSR',
            crew: 'None (Robotic)',
            returnDate: 'Jan 4, 1958 (Atmospheric Decay)',
            shortDesc: 'The historic first artificial satellite launched into Earth orbit.',
            details: 'Sputnik 1 was a polished metal sphere with four external whip antennas that broadcast radio pulses. It shocked the Western world, triggering the Cold War Space Race and prompting the establishment of NASA.',
            achievement: 'First human-made satellite in orbit, initiating the global Space Age.',
            type: 'probe'
        },
        {
            name: 'Luna 2',
            video: 'Space Mission/Luna_2.mp4',
            launchDate: '1959',
            launchTime: '06:39:42 UTC',
            launchPlace: 'Baikonur Cosmodrome, USSR',
            crew: 'None (Robotic)',
            returnDate: 'Sep 14, 1959 (Impacted Lunar Surface)',
            shortDesc: 'The first spacecraft to successfully reach the surface of the Moon.',
            details: 'Luna 2 was launched by the Soviet Union and achieved impact east of Mare Imbrium. It carried radio transmitters, a scintillation counter, and geiger counters, proving the Moon lacks a strong magnetic field.',
            achievement: 'First human-made object to make contact with another celestial body.',
            type: 'lander'
        },
        {
            name: 'Voyager 2',
            video: 'Space Mission/Voyager_2.mp4',
            launchDate: '1977',
            launchTime: '14:29:44 UTC',
            launchPlace: 'Cape Canaveral LC-41, USA',
            crew: 'None (Robotic)',
            returnDate: 'N/A (Active Interstellar Mission)',
            shortDesc: 'The only spacecraft to conduct close flybys of all four outer giant planets.',
            details: 'Voyager 2 was launched on a grand tour of the solar system. It successfully mapped the atmospheres, rings, and moons of Jupiter, Saturn, Uranus, and Neptune, discovering active cryovolcanism on Triton.',
            achievement: 'First and only spacecraft to explore Uranus and Neptune up close.',
            type: 'probe'
        },
        {
            name: 'Voyager 1',
            video: 'Space Mission/Voyager_1.mp4',
            launchDate: '1977',
            launchTime: '12:56:00 UTC',
            launchPlace: 'Cape Canaveral LC-41, USA',
            crew: 'None (Robotic)',
            returnDate: 'N/A (Active Interstellar Mission)',
            shortDesc: 'The farthest human-made object, now cruising in interstellar space.',
            details: 'Voyager 1 explored the Jovian and Saturnian systems, discovering active volcanoes on Io and hints of a thick atmosphere on Titan. It crossed the heliopause into interstellar space in August 2012.',
            achievement: 'First spacecraft to cross into interstellar space, now over 24 billion km away.',
            type: 'probe'
        },
        {
            name: 'Hubble Space Telescope',
            video: 'Space Mission/Hubble_Space_Telescope.mp4',
            launchDate: '1990',
            launchTime: '12:33:51 UTC',
            launchPlace: 'Kennedy Space Center LC-39B, USA',
            crew: 'None (Robotic - Launched via Space Shuttle STS-31)',
            returnDate: 'N/A (Active in Low Earth Orbit)',
            shortDesc: 'The legendary space observatory that revolutionized modern astronomy.',
            details: 'Hubble was deployed from the Space Shuttle Discovery. Free from Earth\'s atmospheric distortion, it has captured iconic images of deep space, helping astronomers confirm the expansion rate of the universe.',
            achievement: 'Confirmed the existence of dark energy and pinned the age of the universe to 13.8 billion years.',
            type: 'telescope'
        },
        {
            name: 'Cassini-Huygens',
            video: 'Space Mission/Cassini-Huygens.mp4',
            launchDate: '1997',
            launchTime: '08:43:00 UTC',
            launchPlace: 'Cape Canaveral LC-40, USA',
            crew: 'None (Robotic)',
            returnDate: 'Sep 15, 2017 (Burned in Saturn)',
            shortDesc: 'A flagship mission that orbited Saturn and landed a probe on Titan.',
            details: 'Cassini spent 13 years orbiting Saturn, discovering liquid methane lakes on Titan and water-ice geysers on Enceladus. It ended its mission with a dramatic dive into Saturn\'s atmosphere to protect habitable moons.',
            achievement: 'First spacecraft to orbit Saturn and first landing in the outer Solar System (Huygens probe).',
            type: 'lander'
        },
        {
            name: 'New Horizons',
            video: 'Space Mission/New_Horizons.mp4',
            launchDate: '2006',
            launchTime: '19:00:00 UTC',
            launchPlace: 'Cape Canaveral SLC-41, USA',
            crew: 'None (Robotic)',
            returnDate: 'N/A (Active in Kuiper Belt)',
            shortDesc: 'The first spacecraft to fly by Pluto and explore the Kuiper Belt.',
            details: 'New Horizons reached Pluto in July 2015, capturing high-resolution photos of its heart-shaped nitrogen ice glacier (Sputnik Planitia) and high mountains, proving Pluto is geologically active.',
            achievement: 'First spacecraft to explore Pluto and fly by a Kuiper Belt object (Arrokoth).',
            type: 'probe'
        },
        {
            name: 'Curiosity Rover',
            video: 'Space Mission/Curiosity.mp4',
            launchDate: '2011',
            launchTime: '15:02:00 UTC',
            launchPlace: 'Cape Canaveral SLC-41, USA',
            crew: 'None (Robotic)',
            returnDate: 'N/A (Active on Martian Surface)',
            shortDesc: 'A car-sized robotic rover exploring Gale Crater on Mars.',
            details: 'Curiosity landed on Mars using a revolutionary "sky crane" maneuver. It discovered ancient riverbeds and geological evidence of liquid water, confirming that Mars once had habitable conditions.',
            achievement: 'Proven that ancient Mars possessed liquid water and conditions capable of supporting microbial life.',
            type: 'lander'
        },
        {
            name: 'Mars Orbiter Mission',
            video: 'Space Mission/Mars_Orbitel.mp4',
            launchDate: '2013',
            launchTime: '09:08:00 UTC',
            launchPlace: 'Satish Dhawan Space Centre, India',
            crew: 'None (Robotic)',
            returnDate: 'Sep 27, 2022 (Mission Ended)',
            shortDesc: 'India\'s historic maiden interplanetary mission to Mars.',
            details: 'Also known as Mangalyaan, the spacecraft was launched by ISRO and successfully entered Martian orbit in September 2014. It studied surface features, morphology, and mineralogy of Mars.',
            achievement: 'First Asian nation to reach Mars orbit, and the most cost-effective interplanetary mission in history.',
            type: 'probe'
        },
        {
            name: 'James Webb Space Telescope',
            video: 'Space Mission/James_Webb_Space_Telescope.mp4',
            launchDate: '2021',
            launchTime: '12:20:00 UTC',
            launchPlace: 'Guiana Space Centre ELA-3, French Guiana',
            crew: 'None (Robotic)',
            returnDate: 'N/A (Active at Sun-Earth L2)',
            shortDesc: 'The most powerful and complex space observatory ever launched.',
            details: 'JWST observes the universe in infrared, allowing it to peer through dust clouds to see the very first stars and galaxies formed after the Big Bang and analyze atmospheres of distant exoplanets.',
            achievement: 'Unfolded a 6.5m gold primary mirror in space and captured the deepest infrared images of the early universe.',
            type: 'telescope'
        },
        {
            name: 'Perseverance Rover',
            video: 'Space Mission/Perseverance.mp4',
            launchDate: '2020',
            launchTime: '11:50:00 UTC',
            launchPlace: 'Cape Canaveral SLC-41, USA',
            crew: 'None (Robotic)',
            returnDate: 'N/A (Active on Martian Surface)',
            shortDesc: 'Advanced astrobiology rover searching for signs of ancient life in Jezero Crater.',
            details: 'Perseverance is searching for signs of biosignatures on Mars. It is caching soil cores for future sample return, carried the Ingenuity helicopter, and demonstrated generating oxygen from Mars carbon dioxide.',
            achievement: 'Recorded the first powered flight on another planet and generated oxygen from Martian atmosphere.',
            type: 'lander'
        },
        {
            name: 'Chandrayaan-3',
            video: 'Space Mission/Chandrayaan-3.mp4',
            launchDate: '2023',
            launchTime: '09:05:17 UTC',
            launchPlace: 'Satish Dhawan Space Centre, India',
            crew: 'None (Robotic)',
            returnDate: 'N/A (Active Lunar South Pole)',
            shortDesc: 'India\'s historic landing near the southern polar region of the Moon.',
            details: 'Chandrayaan-3 successfully soft-landed the Vikram lander and Pragyan rover near the high-latitude southern polar region, conducting thermal, seismic, and chemical assessments of the lunar soil.',
            achievement: 'First nation to soft-land near the lunar South Pole, confirming elements like sulfur in the soil.',
            type: 'lander'
        }
    ];

    let activeMissionFilter = 'all';

    function renderMissionsDashboard() {
        const container = document.getElementById('missions-timeline-list');
        if (!container) return;
        container.innerHTML = '';

        // Sort chronologically (earliest to latest)
        const sortedMissions = [...missionsData].sort((a, b) => parseInt(a.launchDate) - parseInt(b.launchDate));

        const filteredMissions = sortedMissions.filter(mission => {
            if (activeMissionFilter === 'all') return true;
            return mission.type === activeMissionFilter;
        });

        filteredMissions.forEach(mission => {
            const item = document.createElement('div');
            item.className = 'mission-timeline-item';
            item.innerHTML = `
                <div class="mission-timeline-badge">${mission.launchDate}</div>
                <div class="glass-panel mission-card">
                    <div class="mission-video-wrapper">
                        <video src="${mission.video}" loop muted playsinline class="mission-card-video"></video>
                        <div class="mission-video-overlay">
                            <span class="material-symbols-outlined">play_arrow</span>
                        </div>
                    </div>
                    <div style="flex:1; text-align:left;">
                        <h4 style="font-size:18px; font-weight:700; color:var(--white); margin-bottom:4px;">${mission.name}</h4>
                        <p style="color:var(--outline); font-size:13px; line-height:1.4;">${mission.shortDesc}</p>
                    </div>
                    <div>
                        <span class="material-symbols-outlined mission-card-arrow" style="color:var(--primary); font-size:24px; transition:transform var(--transition-normal);">arrow_forward</span>
                    </div>
                </div>
            `;

            // Hover effects for card & video preview
            const card = item.querySelector('.mission-card');
            const video = item.querySelector('.mission-card-video');
            const arrow = item.querySelector('.mission-card-arrow');

            card.addEventListener('mouseenter', () => {
                video.play().catch(e => console.log("Video autoplay blocked", e));
                arrow.style.transform = 'translateX(4px)';
                if (window.soundEffects) window.soundEffects.playHover();
            });

            card.addEventListener('mouseleave', () => {
                video.pause();
                arrow.style.transform = 'none';
            });

            // Click to open modal
            card.addEventListener('click', () => {
                openMissionDetailModal(mission);
            });

            container.appendChild(item);
        });
    }

    // Bind Mission Filter Buttons
    const filterButtons = document.querySelectorAll('#mission-filters button');
    filterButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            if (window.soundEffects) window.soundEffects.playClick();
            
            filterButtons.forEach(b => {
                b.classList.remove('active');
                b.style.borderColor = 'rgba(255, 255, 255, 0.1)';
            });
            btn.classList.add('active');
            btn.style.borderColor = 'var(--primary)';

            activeMissionFilter = btn.getAttribute('data-filter');
            renderMissionsDashboard();
        });
    });

    // Modal Control Functions for Missions
    const missionDetailModal = document.getElementById('mission-detail-modal');
    const missionDetailContent = document.getElementById('mission-detail-content');
    const closeMissionDetailBtn = document.getElementById('btn-close-mission-detail');

    function openMissionDetailModal(mission) {
        if (window.soundEffects) window.soundEffects.playClick();
        
        missionDetailContent.innerHTML = `
            <!-- Video player -->
            <div style="width: 100%; border-radius: 16px; overflow: hidden; border: 2px solid var(--primary); box-shadow: 0 0 25px rgba(0, 227, 253, 0.25); background: #000; position: relative;">
                <video src="${mission.video}" id="mission-modal-video" controls autoplay muted style="width: 100%; display: block; height: 300px; object-fit: cover;"></video>
            </div>
            
            <!-- Heading & details -->
            <div style="display: flex; flex-direction: column; gap: 12px; text-align: left;">
                <div style="display: flex; justify-content: space-between; align-items: start; flex-wrap: wrap; gap: 8px;">
                    <div>
                        <h2 style="font-size: 28px; font-weight: 700; color: var(--white);">${mission.name}</h2>
                        <div style="display: flex; gap: 8px; align-items: center; margin-top: 4px;">
                            <span style="color: var(--primary); font-size: 11px; font-family: monospace; text-transform: uppercase; letter-spacing: 0.1em; background: rgba(0, 227, 253, 0.1); padding: 2px 8px; border-radius: 4px;">${mission.type}</span>
                            <button class="btn-secondary" id="btn-read-mission" style="padding: 2px 8px; font-size: 11px; gap: 4px; display: inline-flex; align-items: center; border-color: rgba(0, 227, 253, 0.3); border-radius: 4px; color: var(--primary);">
                                <span class="material-symbols-outlined" style="font-size: 13px;">volume_up</span>
                                Audio Readout
                            </button>
                        </div>
                    </div>
                    <div style="background: rgba(190, 95, 252, 0.15); border: 1px solid rgba(190, 95, 252, 0.3); border-radius: 8px; padding: 6px 12px; font-family: monospace; font-size: 13px; color: var(--primary-container); font-weight: 700;">
                        LAUNCH YEAR: ${mission.launchDate}
                    </div>
                </div>
                
                <!-- Meta stats grid -->
                <div style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; background: rgba(255, 255, 255, 0.02); border: 1px solid rgba(255, 255, 255, 0.05); border-radius: 12px; padding: 16px;">
                    <div class="stat-row"><span style="color: var(--outline);">Time</span><span class="stat-val" style="font-weight: 700;">${mission.launchTime}</span></div>
                    <div class="stat-row"><span style="color: var(--outline);">Launch Site</span><span class="stat-val" style="font-weight: 700;">${mission.launchPlace}</span></div>
                    <div class="stat-row"><span style="color: var(--outline);">Crew/Humans</span><span class="stat-val" style="font-weight: 700;">${mission.crew}</span></div>
                    <div class="stat-row"><span style="color: var(--outline);">Return/Status</span><span class="stat-val" style="font-weight: 700;">${mission.returnDate}</span></div>
                </div>
            </div>

            <!-- Detailed descriptive text -->
            <div style="border-top: 1px solid rgba(255, 255, 255, 0.08); padding-top: 16px; text-align: left; max-height: 180px; overflow-y: auto; display: flex; flex-direction: column; gap: 12px;" class="custom-scrollbar">
                <div>
                    <h3 style="font-size: 13px; color: var(--primary); text-transform: uppercase; letter-spacing: 0.1em; margin-bottom: 4px;">Mission Summary</h3>
                    <p style="color: var(--on-surface-variant); font-size: 13px; line-height: 1.5;">${mission.details}</p>
                </div>
                <div style="background: rgba(190, 95, 252, 0.05); border: 1px solid rgba(190, 95, 252, 0.15); border-radius: 8px; padding: 12px; display: flex; gap: 10px; align-items: start;">
                    <span class="material-symbols-outlined" style="color: var(--primary-container); font-size: 20px; margin-top: 1px;">insights</span>
                    <div>
                        <strong style="color: var(--white); font-size: 12px; display: block; margin-bottom: 2px;">Key Achievement</strong>
                        <span style="color: var(--outline); font-size: 12px; line-height: 1.4;">${mission.achievement}</span>
                    </div>
                </div>
            </div>
        `;

        // TTS Readout Audio click listener
        const readBtn = document.getElementById('btn-read-mission');
        if (readBtn) {
            readBtn.addEventListener('click', () => {
                if (window.soundEffects) window.soundEffects.playClick();
                speakText(`${mission.name}. Launched in ${mission.launchDate}. ${mission.details}`);
            });
        }

        missionDetailModal.classList.add('active');
    }

    function closeMissionDetailModal() {
        if (window.soundEffects) window.soundEffects.playClick();
        
        // Stop speech readout if speaking
        if (window.speechSynthesis) window.speechSynthesis.cancel();
        
        // Stop video playback safely
        const modalVideo = document.getElementById('mission-modal-video');
        if (modalVideo) {
            modalVideo.pause();
            modalVideo.src = "";
            modalVideo.load();
        }
        
        missionDetailModal.classList.remove('active');
    }

    if (closeMissionDetailBtn) {
        closeMissionDetailBtn.addEventListener('click', closeMissionDetailModal);
    }
    if (missionDetailModal) {
        missionDetailModal.addEventListener('click', (e) => {
            if (e.target === missionDetailModal) {
                closeMissionDetailModal();
            }
        });
    }


    // -----------------------------------------------------------------
    // 15.1 ADDITIONAL CONSOLE INTERACTIVE FEATURES
    // -----------------------------------------------------------------

    // Settings Toggle Button
    const settingsToggleBtn = document.getElementById('settings-toggle-btn');
    if (settingsToggleBtn) {
        settingsToggleBtn.addEventListener('click', () => {
            if (window.soundEffects) window.soundEffects.playClick();
            settingsModal.classList.add('active');
        });
    }

    // Attach File / Telemetry Log Button
    const attachBtn = document.getElementById('attach-file-btn');
    if (attachBtn) {
        const fileInput = document.createElement('input');
        fileInput.type = 'file';
        fileInput.accept = '.txt,.log,.json,.csv';
        fileInput.style.display = 'none';
        document.body.appendChild(fileInput);

        attachBtn.addEventListener('click', () => {
            if (window.soundEffects) window.soundEffects.playClick();
            fileInput.click();
        });

        fileInput.addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (!file) return;
            
            const reader = new FileReader();
            reader.onload = function(evt) {
                const text = evt.target.result;
                chatInput.value = `[ANALYZING TELEMETRY LOG: ${file.name}]\n\n${text.substring(0, 1000)}${text.length > 1000 ? '\n...[TRUNCATED]...' : ''}`;
                chatInput.focus();
                chatInput.style.height = 'auto';
                chatInput.style.height = (chatInput.scrollHeight) + 'px';
                if (window.soundEffects) window.soundEffects.playReceive();
            };
            reader.readAsText(file);
        });
    }


    // Telemetry Comparator
    const compareModal = document.getElementById('compare-modal');
    const compareSelectA = document.getElementById('compare-select-a');
    const compareSelectB = document.getElementById('compare-select-b');
    const compareResults = document.getElementById('compare-results-container');
    const closeCompareBtn = document.getElementById('btn-close-compare');
    const selectALabel = document.getElementById('compare-select-a-label');
    const selectBLabel = document.getElementById('compare-select-b-label');
    
    let currentCompareType = 'planets';

    function openCompareModal(type) {
        if (window.soundEffects) window.soundEffects.playClick();
        currentCompareType = type;
        
        compareSelectA.innerHTML = '';
        compareSelectB.innerHTML = '';
        
        const data = type === 'planets' ? planetsData : satellitesData;
        
        data.forEach((item, index) => {
            const optA = document.createElement('option');
            optA.value = index;
            optA.textContent = item.name;
            compareSelectA.appendChild(optA);
            
            const optB = document.createElement('option');
            optB.value = index;
            optB.textContent = item.name;
            compareSelectB.appendChild(optB);
        });
        
        compareSelectA.value = 0;
        compareSelectB.value = data.length > 1 ? 1 : 0;
        
        selectALabel.textContent = type === 'planets' ? 'Planet A' : 'Satellite A';
        selectBLabel.textContent = type === 'planets' ? 'Planet B' : 'Satellite B';
        
        renderCompareResults();
        compareModal.classList.add('active');
    }

    function parseDistanceToAU(distStr) {
        if (!distStr) return 0;
        const cleanStr = distStr.replace(/,/g, '');
        const val = parseFloat(cleanStr);
        if (distStr.toLowerCase().includes('km')) {
            // 1 AU = 149,597,870.7 km
            return val / 149597870.7;
        }
        return val;
    }

    function renderCompareResults() {
        const valA = parseInt(compareSelectA.value);
        const valB = parseInt(compareSelectB.value);
        
        const data = currentCompareType === 'planets' ? planetsData : satellitesData;
        const itemA = data[valA];
        const itemB = data[valB];
        
        if (!itemA || !itemB) return;
        
        let html = '';
        
        if (currentCompareType === 'planets') {
            const numA = parseFloat(itemA.gravity);
            const numB = parseFloat(itemB.gravity);
            const gravityHighlight = numA > numB ? 'A' : (numB > numA ? 'B' : '');
            
            const distA = parseDistanceToAU(itemA.dist);
            const distB = parseDistanceToAU(itemB.dist);
            const distHighlight = distA > distB ? 'A' : (distB > distA ? 'B' : '');

            html = `
                <table style="width: 100%; border-collapse: collapse; text-align: left; font-size: 13px;">
                    <thead>
                        <tr style="border-bottom: 2px solid rgba(255, 255, 255, 0.15);">
                            <th style="padding: 10px 8px; color: var(--outline); font-family:'Space Grotesk'; font-size:11px; text-transform:uppercase;">Parameter</th>
                            <th style="padding: 10px 8px; color: var(--primary); font-size: 15px; font-weight:700;">${itemA.name}</th>
                            <th style="padding: 10px 8px; color: var(--secondary); font-size: 15px; font-weight:700;">${itemB.name}</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr style="border-bottom: 1px solid rgba(255, 255, 255, 0.05);">
                            <td style="padding: 12px 8px; font-weight: 500; color: var(--outline);">Visual Profile</td>
                            <td style="padding: 12px 8px;">
                                <img src="${itemA.image}" style="width: 44px; height: 44px; border-radius: 50%; border: 1px solid var(--primary); object-fit: cover;">
                            </td>
                            <td style="padding: 12px 8px;">
                                <img src="${itemB.image}" style="width: 44px; height: 44px; border-radius: 50%; border: 1px solid var(--secondary); object-fit: cover;">
                            </td>
                        </tr>
                        <tr style="border-bottom: 1px solid rgba(255, 255, 255, 0.05);">
                            <td style="padding: 12px 8px; font-weight: 500; color: var(--outline);">Distance to Sun</td>
                            <td style="padding: 12px 8px; font-family: monospace; ${distHighlight === 'A' ? 'color: var(--primary); font-weight: 700;' : ''}">${itemA.dist}</td>
                            <td style="padding: 12px 8px; font-family: monospace; ${distHighlight === 'B' ? 'color: var(--secondary); font-weight: 700;' : ''}">${itemB.dist}</td>
                        </tr>
                        <tr style="border-bottom: 1px solid rgba(255, 255, 255, 0.05);">
                            <td style="padding: 12px 8px; font-weight: 500; color: var(--outline);">Surface Gravity</td>
                            <td style="padding: 12px 8px; font-family: monospace; ${gravityHighlight === 'A' ? 'color: var(--primary); font-weight: 700;' : ''}">${itemA.gravity}</td>
                            <td style="padding: 12px 8px; font-family: monospace; ${gravityHighlight === 'B' ? 'color: var(--secondary); font-weight: 700;' : ''}">${itemB.gravity}</td>
                        </tr>
                        <tr style="border-bottom: 1px solid rgba(255, 255, 255, 0.05);">
                            <td style="padding: 12px 8px; font-weight: 500; color: var(--outline);">Mean Temperature</td>
                            <td style="padding: 12px 8px; font-family: monospace; color: var(--on-surface-variant);">${itemA.temp}</td>
                            <td style="padding: 12px 8px; font-family: monospace; color: var(--on-surface-variant);">${itemB.temp}</td>
                        </tr>
                        <tr style="border-bottom: 1px solid rgba(255, 255, 255, 0.05);">
                            <td style="padding: 12px 8px; font-weight: 500; color: var(--outline);">Mass Index</td>
                            <td style="padding: 12px 8px; font-family: monospace; color: var(--on-surface-variant);">${itemA.mass}</td>
                            <td style="padding: 12px 8px; font-family: monospace; color: var(--on-surface-variant);">${itemB.mass}</td>
                        </tr>
                        <tr style="border-bottom: 1px solid rgba(255, 255, 255, 0.05);">
                            <td style="padding: 12px 8px; font-weight: 500; color: var(--outline);">Rotational Day</td>
                            <td style="padding: 12px 8px; font-family: monospace; color: var(--on-surface-variant);">${itemA.dayLength}</td>
                            <td style="padding: 12px 8px; font-family: monospace; color: var(--on-surface-variant);">${itemB.dayLength}</td>
                        </tr>
                        <tr style="border-bottom: 1px solid rgba(255, 255, 255, 0.05);">
                            <td style="padding: 12px 8px; font-weight: 500; color: var(--outline);">Atmospheric Mix</td>
                            <td style="padding: 12px 8px; color: var(--on-surface-variant); line-height: 1.4; max-width: 220px; font-size:12px;">${itemA.atmosphere}</td>
                            <td style="padding: 12px 8px; color: var(--on-surface-variant); line-height: 1.4; max-width: 220px; font-size:12px;">${itemB.atmosphere}</td>
                        </tr>
                    </tbody>
                </table>
            `;
        } else {
            html = `
                <table style="width: 100%; border-collapse: collapse; text-align: left; font-size: 13px;">
                    <thead>
                        <tr style="border-bottom: 2px solid rgba(255, 255, 255, 0.15);">
                            <th style="padding: 10px 8px; color: var(--outline); font-family:'Space Grotesk'; font-size:11px; text-transform:uppercase;">Parameter</th>
                            <th style="padding: 10px 8px; color: var(--primary); font-size: 15px; font-weight:700;">${itemA.name}</th>
                            <th style="padding: 10px 8px; color: var(--secondary); font-size: 15px; font-weight:700;">${itemB.name}</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr style="border-bottom: 1px solid rgba(255, 255, 255, 0.05);">
                            <td style="padding: 12px 8px; font-weight: 500; color: var(--outline);">Visual Profile</td>
                            <td style="padding: 12px 8px;">
                                <img src="${itemA.image}" style="width: 50px; height: 32px; border-radius: 4px; border: 1px solid var(--primary); object-fit: cover;">
                            </td>
                            <td style="padding: 12px 8px;">
                                <img src="${itemB.image}" style="width: 50px; height: 32px; border-radius: 4px; border: 1px solid var(--secondary); object-fit: cover;">
                            </td>
                        </tr>
                        <tr style="border-bottom: 1px solid rgba(255, 255, 255, 0.05);">
                            <td style="padding: 12px 8px; font-weight: 500; color: var(--outline);">Operator</td>
                            <td style="padding: 12px 8px; color: var(--on-surface-variant); font-weight: 500;">${itemA.operator}</td>
                            <td style="padding: 12px 8px; color: var(--on-surface-variant); font-weight: 500;">${itemB.operator}</td>
                        </tr>
                        <tr style="border-bottom: 1px solid rgba(255, 255, 255, 0.05);">
                            <td style="padding: 12px 8px; font-weight: 500; color: var(--outline);">Launch Date</td>
                            <td style="padding: 12px 8px; font-family: monospace; color: var(--on-surface-variant);">${itemA.launchDate}</td>
                            <td style="padding: 12px 8px; font-family: monospace; color: var(--on-surface-variant);">${itemB.launchDate}</td>
                        </tr>
                        <tr style="border-bottom: 1px solid rgba(255, 255, 255, 0.05);">
                            <td style="padding: 12px 8px; font-weight: 500; color: var(--outline);">Orbit Configuration</td>
                            <td style="padding: 12px 8px; color: var(--on-surface-variant);">${itemA.orbitType}</td>
                            <td style="padding: 12px 8px; color: var(--on-surface-variant);">${itemB.orbitType}</td>
                        </tr>
                        <tr style="border-bottom: 1px solid rgba(255, 255, 255, 0.05);">
                            <td style="padding: 12px 8px; font-weight: 500; color: var(--outline);">Operational Status</td>
                            <td style="padding: 12px 8px; font-family: monospace; color: var(--primary); font-weight:700;">${itemA.status}</td>
                            <td style="padding: 12px 8px; font-family: monospace; color: var(--secondary); font-weight:700;">${itemB.status}</td>
                        </tr>
                        <tr style="border-bottom: 1px solid rgba(255, 255, 255, 0.05);">
                            <td style="padding: 12px 8px; font-weight: 500; color: var(--outline);">Primary Purpose</td>
                            <td style="padding: 12px 8px; color: var(--on-surface-variant); line-height: 1.4; max-width: 220px; font-size:12px;">${itemA.purpose}</td>
                            <td style="padding: 12px 8px; color: var(--on-surface-variant); line-height: 1.4; max-width: 220px; font-size:12px;">${itemB.purpose}</td>
                        </tr>
                    </tbody>
                </table>
            `;
        }
        
        compareResults.innerHTML = html;
    }

    function closeCompareModal() {
        if (window.soundEffects) window.soundEffects.playClick();
        compareModal.classList.remove('active');
    }

    const btnComparePlanets = document.getElementById('btn-compare-planets');
    if (btnComparePlanets) {
        btnComparePlanets.addEventListener('click', () => openCompareModal('planets'));
    }
    
    const btnCompareSatellites = document.getElementById('btn-compare-satellites');
    if (btnCompareSatellites) {
        btnCompareSatellites.addEventListener('click', () => openCompareModal('satellites'));
    }

    if (compareSelectA) compareSelectA.addEventListener('change', renderCompareResults);
    if (compareSelectB) compareSelectB.addEventListener('change', renderCompareResults);
    if (closeCompareBtn) closeCompareBtn.addEventListener('click', closeCompareModal);
    if (compareModal) {
        compareModal.addEventListener('click', (e) => {
            if (e.target === compareModal) closeCompareModal();
        });
    }

    // -----------------------------------------------------------------
    // 15.2 API LINK STATUS VERIFICATION (via proxy health-check)
    // -----------------------------------------------------------------
    async function verifyAPIKey() {
        const badge = document.getElementById('ai-status-badge');
        const dot = badge ? badge.querySelector('.status-dot') : null;
        const textNode = badge ? badge.lastChild : null;
        
        // Send a minimal probe through the proxy to check the link is alive.
        // The proxy returns 500 if the server env key is missing, 200/non-200 otherwise.
        try {
            const probeBody = {
                model: 'google/gemini-2.5-flash',
                messages: [{ role: 'user', content: 'ping' }],
                max_tokens: 1
            };
            const response = await fetch(CHAT_PROXY_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(probeBody)
            });
            
            // 200 or model-level error (4xx from upstream) both mean the proxy is reachable
            if (response.status !== 500 && response.status !== 502) {
                if (badge && dot) {
                    dot.style.background = "#00e676";
                    dot.style.boxShadow = "0 0 10px #00e676";
                    badge.style.color = "#00e676";
                    badge.style.borderColor = "rgba(0, 230, 118, 0.3)";
                    if (textNode) textNode.textContent = " AI Link: Active";
                }
                return true;
            }
            
            if (badge && dot) {
                dot.style.background = "#ff1744";
                dot.style.boxShadow = "0 0 10px #ff1744";
                badge.style.color = "#ff1744";
                badge.style.borderColor = "rgba(255, 23, 68, 0.3)";
                if (textNode) textNode.textContent = " AI Link: Offline";
            }
            return false;
        } catch (e) {
            if (badge && dot) {
                dot.style.background = "#ff5722";
                dot.style.boxShadow = "0 0 10px #ff5722";
                badge.style.color = "#ff5722";
                badge.style.borderColor = "rgba(255, 87, 34, 0.3)";
                if (textNode) textNode.textContent = " AI Link: Error";
            }
            return false;
        }
    }

    // -----------------------------------------------------------------
    // 16. INIT CONSOLE SETUP
    // -----------------------------------------------------------------
    loadState();
    switchView(state.activeView);
    verifyAPIKey();
});
