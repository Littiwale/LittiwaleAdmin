const API_URL = '/api';
let authPin = localStorage.getItem('adminPin') || '';
let authToken = localStorage.getItem('adminToken') || '';
var adminReelsList = [];
var adminDealsList = [];

// Instant background server & DB connection warmup (Eliminates Vercel cold starts)
(function warmUpBackend() {
    try {
        fetch('/api/health', { method: 'GET', keepalive: true }).catch(() => {});
    } catch(e) {}
})();

// Instant Fast Cache Restore (0ms)
try {
    const cm = localStorage.getItem('lw_admin_menu_cache');
    window.cachedMenuItems = cm ? JSON.parse(cm) : [];
    const cc = localStorage.getItem('lw_admin_cat_cache');
    window.cachedCategories = cc ? JSON.parse(cc) : [];
} catch(e) {
    window.cachedMenuItems = [];
    window.cachedCategories = [];
}
window.cachedAnnouncements = [];
window.cachedCustomerReviews = [];
window.cachedCoupons = [];
window.cachedStoreSettings = [];

function loadMenu() {
    return fetchAndRenderMenu();
}

// =======================
// GLOBAL MODAL CONTROLLERS
// =======================
window.openModal = function(modalId) {
    const modal = document.getElementById(modalId);
    if (!modal) return;
    modal.classList.remove('hidden');
    modal.classList.add('active');
    modal.style.display = 'flex';
    
    if (modalId === 'menu-modal') {
        const title = document.getElementById('menu-modal-title');
        if (title && !document.getElementById('menu-id').value) title.textContent = 'Add Menu Item';
        if (typeof updateCategoryFilterOptions === 'function') updateCategoryFilterOptions();
        if (typeof updateLivePreview === 'function') updateLivePreview();
    }
};

window.closeModal = function(modalId) {
    const modal = document.getElementById(modalId);
    if (!modal) return;
    modal.classList.add('hidden');
    modal.classList.remove('active');
    modal.style.display = 'none';
};

window.openMenuModal = function(item = null) {
    if (item) {
        window.editMenu(item._id || item);
    } else {
        const form = document.getElementById('menu-form');
        if (form) form.reset();
        document.getElementById('menu-id').value = '';
        document.getElementById('menu-modal-title').textContent = 'Add Menu Item';
        currentBase64Image = '';
        const previewDiv = document.getElementById('menu-image-preview');
        if (previewDiv) {
            previewDiv.innerHTML = '';
            previewDiv.style.display = 'none';
        }
        const imgPrev = document.getElementById('lw-preview-img');
        const placeholder = document.getElementById('lw-preview-placeholder');
        if (imgPrev) imgPrev.style.display = 'none';
        if (placeholder) placeholder.style.display = 'flex';
        
        window.updateLivePreview();
        window.openModal('menu-modal');
    }
};

// =======================
// GLOBAL TOAST NOTIFICATIONS & CONFIRM DIALOG
// =======================
window.formatAdminOrderItemRow = function(it) {
    const isGift = Boolean(it && (it.isFree || it.isFreeGift || Number(it.price) === 0));
    const safeName = window.escapeAdminOrderHtml ? window.escapeAdminOrderHtml(it.name) : String(it.name || '');
    const imgThumb = isGift && it.image
        ? `<img src="${window.escapeAdminOrderHtml ? window.escapeAdminOrderHtml(it.image) : it.image}" alt="" style="width:28px;height:28px;border-radius:6px;object-fit:cover;border:1px solid rgba(34,197,94,0.45);vertical-align:middle;margin-right:6px;">`
        : '';
    return `
        <div style="display:flex; justify-content:space-between; align-items:center; font-size:12.5px; border-bottom:1px solid rgba(255,255,255,0.05); padding:5px 6px; ${isGift ? 'background:rgba(34,197,94,0.08); border-radius:6px;' : ''}">
            <div style="display:flex; align-items:center; gap:4px; flex-wrap:wrap;">
                ${imgThumb}
                <strong style="color:#fff;">${it.quantity || 1}x</strong>
                <span style="color:${isGift ? '#86efac' : '#cbd5e1'}; margin-left:2px; font-weight:${isGift ? '700' : '500'};">${safeName}</span>
                ${isGift ? `<span style="background:rgba(34,197,94,0.2);color:#4ade80;font-size:10px;font-weight:800;padding:1px 6px;border-radius:999px;">FREE GIFT 🎁</span>` : ''}
            </div>
            <strong style="color:${isGift ? '#4ade80' : 'var(--brand-gold)'}; white-space:nowrap;">${isGift ? 'FREE' : `₹${it.subtotal || (it.price * (it.quantity || 1))}`}</strong>
        </div>
    `;
};

window.CLOUD_KITCHEN_PICKUP_ADDRESS = 'Littiwale Cloud Kitchen, Ward No. 7, Punjabi Para, Barbil, Odisha 758035';
window.CLOUD_KITCHEN_MAP_URL = 'https://maps.google.com/maps?q=22.1152751,85.3871145';

window.isMobileWhatsAppClient = function() {
    const ua = navigator.userAgent || '';
    const coarseTouch = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua) || (coarseTouch && navigator.maxTouchPoints > 0 && window.innerWidth <= 900);
};

window.normalizeWhatsAppPhone = function(phone) {
    const digits = String(phone || '').replace(/\D/g, '');
    if (!digits) return '';
    return digits.length === 10 ? `91${digits}` : digits;
};

window.buildWhatsAppUrl = function(phone, message = '') {
    const targetPhone = window.normalizeWhatsAppPhone(phone);
    if (!targetPhone) return '';
    const encoded = message ? encodeURIComponent(message) : '';
    // Desktop WhatsApp Web corrupts multi-byte UTF-8 emojis during wa.me -> api.whatsapp.com -> web.whatsapp.com redirects.
    if (window.isMobileWhatsAppClient()) {
        return encoded ? `https://wa.me/${targetPhone}?text=${encoded}` : `https://wa.me/${targetPhone}`;
    }
    return encoded
        ? `https://web.whatsapp.com/send?phone=${targetPhone}&text=${encoded}`
        : `https://web.whatsapp.com/send?phone=${targetPhone}`;
};

window.openWhatsAppMessage = function(phone, message = '') {
    const url = window.buildWhatsAppUrl(phone, message);
    if (!url) return false;
    window.open(url, '_blank', 'noopener');
    return true;
};

window.copyWhatsAppMessageText = async function(message, label = 'Message') {
    const text = String(message || '');
    if (!text) return false;
    try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            await navigator.clipboard.writeText(text);
        } else {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
        }
        window.showAdminToast(`📋 ${label} copied with emojis — ready to paste in WhatsApp!`, 'success');
        return true;
    } catch (e) {
        window.showAdminToast('Could not copy automatically — please allow clipboard permission', 'warning');
        return false;
    }
};

window.formatAdminOrderItemDisplay = function(it) {
    const rawName = String(it?.name || 'Dish Item').trim();
    const opt = String(it?.selectedOption || '').trim();
    if (!opt || rawName.toLowerCase().includes(opt.toLowerCase())) return rawName;
    return `${rawName} (${opt})`;
};

window.formatAdminWaOrderItem = function(it) {
    const qty = it.quantity || 1;
    const itemName = window.formatAdminOrderItemDisplay(it);
    const isGift = Boolean(it && (it.isFree || it.isFreeGift || Number(it.price) === 0));
    if (isGift) {
        return `• 🎁 *FREE GIFT (PACK MUST):* ${qty}x ${itemName} — FREE`;
    }
    return `• ${qty}x ${itemName} (₹${it.subtotal || (it.price * qty)})`;
};

window.showAdminToast = function(message, type = 'success', title = '') {
    let container = document.getElementById('admin-toast-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'admin-toast-container';
        document.body.appendChild(container);
    }
    
    container.innerHTML = '';

    const toast = document.createElement('div');
    toast.className = `admin-toast ${type}`;
    
    let defaultIcon = '✅';
    let defaultTitle = 'Success';
    if (type === 'error') {
        defaultIcon = '❌';
        defaultTitle = 'Error';
    } else if (type === 'warning') {
        defaultIcon = '⚠️';
        defaultTitle = 'Notice';
    } else if (type === 'info') {
        defaultIcon = 'ℹ️';
        defaultTitle = 'Information';
    }

    toast.innerHTML = `
        <div class="toast-icon">${defaultIcon}</div>
        <div class="toast-content">
            <div class="toast-title">${title || defaultTitle}</div>
            <div class="toast-message">${message}</div>
        </div>
        <button class="toast-close" onclick="this.parentElement.remove()">&times;</button>
    `;

    container.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(15px) scale(0.95)';
        setTimeout(() => toast.remove(), 300);
    }, 3200);
};

window.showConfirm = function(title, message, btnText = 'Confirm', isDanger = true) {
    return new Promise((resolve) => {
        const modal = document.getElementById('confirm-modal');
        if (!modal) {
            return resolve(confirm(message || title));
        }
        
        document.getElementById('confirm-title').textContent = title || 'Confirm Action';
        document.getElementById('confirm-message').textContent = message || 'Are you sure you want to proceed?';
        
        const okBtn = document.getElementById('confirm-ok');
        const cancelBtn = document.getElementById('confirm-cancel');
        
        if (okBtn) {
            okBtn.textContent = btnText;
            okBtn.className = isDanger ? 'btn btn-danger' : 'btn btn-primary';
        }
        
        const cleanup = () => {
            window.closeModal('confirm-modal');
            okBtn.onclick = null;
            cancelBtn.onclick = null;
        };
        
        okBtn.onclick = () => {
            cleanup();
            resolve(true);
        };
        
        cancelBtn.onclick = () => {
            cleanup();
            resolve(false);
        };
        
        window.openModal('confirm-modal');
    });
};


// =======================
// UNIVERSAL CLIENT-SIDE WEBP AUTO-COMPRESSOR
// =======================
window.compressImageToWebP = function(file, maxWidth = 800, quality = 0.82) {
    return new Promise((resolve, reject) => {
        if (!file) return resolve('');
        const reader = new FileReader();
        reader.onload = function(event) {
            const img = new Image();
            img.onload = function() {
                const canvas = document.createElement('canvas');
                let width = img.width;
                let height = img.height;

                if (width > maxWidth) {
                    height = Math.round((height * maxWidth) / width);
                    width = maxWidth;
                }

                canvas.width = width;
                canvas.height = height;

                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);

                // Convert automatically to lightweight WebP format
                const webpDataUrl = canvas.toDataURL('image/webp', quality);
                resolve(webpDataUrl);
            };
            img.onerror = (err) => resolve(event.target.result);
            img.src = event.target.result;
        };
        reader.onerror = (err) => reject(err);
        reader.readAsDataURL(file);
    });
};

// DOM Elements
const loginScreen = document.getElementById('login-screen');
const dashboardScreen = document.getElementById('dashboard-screen');
const pinInput = document.getElementById('pin-input');
const loginBtn = document.getElementById('login-btn');
const loginError = document.getElementById('login-error');
const logoutBtn = document.getElementById('logout-btn');
const navItems = document.querySelectorAll('.nav-item');
const tabSections = document.querySelectorAll('.tab-section');

function getInitialActiveSection() {
    // 1. Check URL Hash
    const hash = (window.location.hash || '').replace(/^#/, '').trim();
    if (hash) {
        if (hash.startsWith('media-')) {
            const cmsTab = hash.replace('media-', '');
            sessionStorage.setItem('lw_admin_active_cms_tab', cmsTab);
            return 'media-section';
        }
        const candidateId = hash.endsWith('-section') ? hash : `${hash}-section`;
        if (document.getElementById(candidateId)) return candidateId;
    }
    // 2. Check Session Storage
    const saved = sessionStorage.getItem('lw_admin_active_section');
    if (saved && document.getElementById(saved)) return saved;

    return 'dashboard-section';
}

// Initialize App
function init() {
    // Sync header profile name
    try {
        const storedUser = localStorage.getItem('adminUser');
        const nameEl = document.querySelector('.header-profile-name');
        if (storedUser) {
            const user = JSON.parse(storedUser);
            if (nameEl) nameEl.textContent = (user.name || 'Tushar').replace(/\s*\(Super Admin\)/i, '');
        } else {
            if (nameEl) nameEl.textContent = 'Tushar';
        }
    } catch(e) {}

    if (authToken || authPin) {
        showDashboard();
        const startSec = getInitialActiveSection();
        window.switchSection(startSec);
        const savedCmsTab = sessionStorage.getItem('lw_admin_active_cms_tab');
        if (startSec === 'media-section' && savedCmsTab && typeof window.switchCmsSubTab === 'function') {
            window.switchCmsSubTab(savedCmsTab);
        }
        fetchData();
    } else {
        showLogin();
    }
}

// =======================
// GLOBAL SEARCH CONTROLLER
// =======================
window.handleGlobalSearch = function(e) {
    const query = (e.target.value || '').trim().toLowerCase();
    const dropdown = document.getElementById('global-search-results');
    if (!dropdown) return;

    if (!query) {
        dropdown.style.display = 'none';
        dropdown.innerHTML = '';
        return;
    }

    const results = [];

    // 1. Search Sections / Pages
    const sections = [
        { name: 'Dashboard Overview', icon: '📊', sectionId: 'dashboard-section' },
        { name: 'Menu Catalog (151 Dishes)', icon: '🍱', sectionId: 'menu-section' },
        { name: 'Live Orders Management', icon: '🛍️', sectionId: 'orders-section' },
        { name: 'Finance & Online Revenue', icon: '💰', sectionId: 'finance-section' },
        { name: 'Analytics & Reports', icon: '📈', sectionId: 'analytics-section' },
        { name: 'Store Opening Hours & Delivery', icon: '⏰', sectionId: 'settings-section' },
        { name: 'Discount Coupons & Promos', icon: '🏷️', sectionId: 'coupons-section' },
        { name: 'Media Library Gallery', icon: '🖼️', sectionId: 'media-library-section' },
        { name: 'Website Hero Section CMS', icon: '✨', sectionId: 'media-section', tab: 'hero-tab' },
        { name: 'About Us Story CMS', icon: 'ℹ️', sectionId: 'media-section', tab: 'about-tab' },
        { name: 'Social Reels & Instagram CMS', icon: '📱', sectionId: 'media-section', tab: 'reels-tab' },
        { name: 'Craziest Deals CMS', icon: '🔥', sectionId: 'media-section', tab: 'deals-tab' },
        { name: 'Announcements Banner CMS', icon: '📢', sectionId: 'media-section', tab: 'announcements-tab' }
    ];

    sections.forEach(s => {
        if (s.name.toLowerCase().includes(query)) {
            results.push({
                type: 'Section',
                title: s.name,
                subtitle: 'Navigation Jump',
                icon: s.icon,
                action: () => {
                    window.switchSection(s.sectionId);
                    if (s.tab && typeof window.switchToCmsTab === 'function') window.switchToCmsTab(s.tab);
                    dropdown.style.display = 'none';
                    e.target.value = '';
                }
            });
        }
    });

    // 2. Search Dishes (Smart Search with Synonyms & Typos)
    const matchedDishes = typeof window.smartMenuSearchEngine === 'function'
        ? window.smartMenuSearchEngine(window.cachedMenuItems || [], query)
        : (window.cachedMenuItems || []).filter(d => (d.name && d.name.toLowerCase().includes(query)) || (d.category && d.category.toLowerCase().includes(query)));
    
    matchedDishes.slice(0, 8).forEach(dish => {
        const dishName = dish.name || '';
        const category = dish.category || '';
        results.push({
            type: 'Dish',
            title: dishName,
            subtitle: `₹${dish.price} • ${category} • ${dish.isPureVeg ? '🟢 Veg' : '🔴 Non-Veg'}`,
            icon: '🍲',
            action: () => {
                window.switchSection('menu-section');
                if (typeof openMenuModal === 'function') {
                    openMenuModal(dish._id || dish.id);
                }
                dropdown.style.display = 'none';
                e.target.value = '';
            }
        });
    });

    // 3. Search Coupons
    const coupons = window.cachedCoupons || [];
    coupons.forEach(cp => {
        if ((cp.code || '').toLowerCase().includes(query)) {
            results.push({
                type: 'Coupon',
                title: cp.code,
                subtitle: `${cp.discountPercent || cp.discountAmount}% OFF Promo Code`,
                icon: '🏷️',
                action: () => {
                    window.switchSection('coupons-section');
                    dropdown.style.display = 'none';
                    e.target.value = '';
                }
            });
        }
    });

    if (results.length === 0) {
        dropdown.innerHTML = `<div style="padding:16px; text-align:center; color:var(--text-muted); font-size:12.5px;">No dishes or pages matching "${e.target.value}"</div>`;
        dropdown.style.display = 'block';
        return;
    }

    // Render results
    let html = `<div style="font-size:11px; font-weight:700; color:var(--text-dim); text-transform:uppercase; letter-spacing:0.5px; padding:6px 10px 8px; text-align:left;">Results (${results.length})</div>`;
    results.slice(0, 10).forEach((item, idx) => {
        html += `
            <div onclick="window._globalSearchResults[${idx}]()" style="display:flex; align-items:center; gap:10px; padding:8px 10px; border-radius:8px; cursor:pointer; transition:background 0.15s; margin-bottom:2px;" onmouseover="this.style.background='rgba(255,255,255,0.06)'" onmouseout="this.style.background='transparent'">
                <span style="font-size:16px; width:24px; text-align:center;">${item.icon}</span>
                <div style="flex:1; min-width:0; text-align:left;">
                    <div style="font-size:13px; font-weight:600; color:#fff; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${item.title}</div>
                    <div style="font-size:11px; color:var(--text-muted);">${item.subtitle}</div>
                </div>
                <span style="font-size:10px; font-weight:700; background:rgba(255,255,255,0.08); color:var(--text-dim); padding:2px 6px; border-radius:4px;">${item.type}</span>
            </div>
        `;
    });

    window._globalSearchResults = results.map(r => r.action);
    dropdown.innerHTML = html;
    dropdown.style.display = 'block';
};

// Global click outside to close search dropdown
document.addEventListener('click', (e) => {
    const searchWrapper = document.getElementById('global-search-input')?.parentElement;
    const dropdown = document.getElementById('global-search-results');
    if (dropdown && searchWrapper && !searchWrapper.contains(e.target)) {
        dropdown.style.display = 'none';
    }
});

// =======================
// 2-STEP DOUBLE SECURITY AUTHENTICATION (Password -> Security PIN)
// =======================
let currentIdType = 'email';
let tempAuthToken = '';

window.switchIdType = function(type) {
    currentIdType = type;
    const emailGroup = document.getElementById('email-input-group');
    const phoneGroup = document.getElementById('phone-input-group');
    const btnEmail = document.getElementById('btn-type-email');
    const btnPhone = document.getElementById('btn-type-phone');
    const errorEl = document.getElementById('login-error');
    if (errorEl) errorEl.textContent = '';

    if (type === 'email') {
        if (emailGroup) emailGroup.style.display = 'block';
        if (phoneGroup) phoneGroup.style.display = 'none';
        if (btnEmail) {
            btnEmail.style.background = 'rgba(255,255,255,0.14)';
            btnEmail.style.color = '#fff';
            btnEmail.style.fontWeight = '700';
        }
        if (btnPhone) {
            btnPhone.style.background = 'transparent';
            btnPhone.style.color = 'var(--text-muted)';
            btnPhone.style.fontWeight = '600';
        }
        document.getElementById('login-email')?.focus();
    } else {
        if (emailGroup) emailGroup.style.display = 'none';
        if (phoneGroup) phoneGroup.style.display = 'block';
        if (btnPhone) {
            btnPhone.style.background = 'rgba(255,255,255,0.14)';
            btnPhone.style.color = '#fff';
            btnPhone.style.fontWeight = '700';
        }
        if (btnEmail) {
            btnEmail.style.background = 'transparent';
            btnEmail.style.color = 'var(--text-muted)';
            btnEmail.style.fontWeight = '600';
        }
        document.getElementById('login-phone')?.focus();
    }
};

window.togglePasswordVisibility = function(inputId) {
    const el = document.getElementById(inputId);
    const eyeClosed = document.getElementById('eye-icon-closed');
    const eyeOpen = document.getElementById('eye-icon-open');
    if (el) {
        if (el.type === 'password') {
            el.type = 'text';
            if (eyeClosed) eyeClosed.style.display = 'none';
            if (eyeOpen) eyeOpen.style.display = 'block';
        } else {
            el.type = 'password';
            if (eyeClosed) eyeClosed.style.display = 'block';
            if (eyeOpen) eyeOpen.style.display = 'none';
        }
    }
};

// STEP 1: Verify Password
window.handleStep1Login = async function(e) {
    if (e) e.preventDefault();
    let identifier = '';
    if (currentIdType === 'email') {
        identifier = document.getElementById('login-email')?.value.trim();
        if (!identifier) {
            const errorEl = document.getElementById('login-error');
            if (errorEl) errorEl.textContent = 'Please enter your Admin Email';
            return;
        }
    } else {
        const phone = document.getElementById('login-phone')?.value.trim();
        if (!phone || phone.length < 10) {
            const errorEl = document.getElementById('login-error');
            if (errorEl) errorEl.textContent = 'Please enter a valid 10-digit mobile number';
            return;
        }
        identifier = phone;
    }

    const password = document.getElementById('login-password')?.value;
    if (!password) {
        const errorEl = document.getElementById('login-error');
        if (errorEl) errorEl.textContent = 'Please enter your password';
        return;
    }

    const errorEl = document.getElementById('login-error');
    if (errorEl) errorEl.textContent = '';
    const btn = document.getElementById('login-step1-btn');
    if (btn) btn.textContent = 'Verifying...';

    try {
        const res = await fetch(`${API_URL}/login/step1`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ identifier, password })
        });
        const data = await res.json();
        if (btn) btn.textContent = 'Verify Password →';

        if (data.success && data.requirePin) {
            tempAuthToken = data.tempToken || '';
            // Transition to Step 2 PIN
            document.getElementById('login-step1-form').style.display = 'none';
            document.getElementById('login-step2-form').style.display = 'block';
            
            const step1Badge = document.getElementById('step1-badge');
            const step2Badge = document.getElementById('step2-badge');
            if (step1Badge) {
                step1Badge.style.background = 'rgba(34,197,94,0.2)';
                step1Badge.style.color = '#4ade80';
            }
            if (step2Badge) {
                step2Badge.style.background = 'var(--brand-orange)';
                step2Badge.style.color = '#fff';
            }

            const pinInput = document.getElementById('login-step2-pin');
            if (pinInput) {
                pinInput.value = '';
                pinInput.focus();
            }
        } else {
            if (errorEl) errorEl.textContent = data.error || 'Incorrect Email/Phone or Password';
        }
    } catch(err) {
        if (btn) btn.textContent = 'Verify Password →';
        if (errorEl) errorEl.textContent = 'Server connection error. Try again.';
    }
};

// STEP 2: Verify Security PIN & Unlock Dashboard
window.handleStep2Login = async function(e) {
    if (e) e.preventDefault();
    const pin = document.getElementById('login-step2-pin')?.value.trim();
    const errorEl = document.getElementById('login-error');
    if (errorEl) errorEl.textContent = '';

    if (!pin || pin.length < 4) {
        if (errorEl) errorEl.textContent = 'Please enter 4-digit Security PIN';
        return;
    }

    const btn = document.getElementById('login-step2-btn');
    if (btn) btn.textContent = 'Unlocking...';

    try {
        const res = await fetch(`${API_URL}/login/step2`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ tempToken: tempAuthToken, pin })
        });
        const data = await res.json();
        if (btn) btn.textContent = 'Unlock Dashboard 🚀';

        if (data.success) {
            authToken = data.token || '';
            authPin = data.pin || '1234';
            localStorage.setItem('adminToken', authToken);
            localStorage.setItem('adminPin', authPin);
            if (data.user) {
                localStorage.setItem('adminUser', JSON.stringify(data.user));
                const nameEl = document.querySelector('.header-profile-name');
                if (nameEl) nameEl.textContent = (data.user.name || 'Tushar').replace(/\s*\(Super Admin\)/i, '');
            }
            showDashboard();
            fetchData();
        } else {
            if (errorEl) errorEl.textContent = data.error || 'Invalid 4-Digit Security PIN';
        }
    } catch(err) {
        if (btn) btn.textContent = 'Unlock Dashboard 🚀';
        if (errorEl) errorEl.textContent = 'Server connection error. Try again.';
    }
};

window.backToStep1 = function() {
    const step2 = document.getElementById('login-step2-form');
    const step1 = document.getElementById('login-step1-form');
    if (step2) step2.style.display = 'none';
    if (step1) step1.style.display = 'block';

    const step1Badge = document.getElementById('step1-badge');
    const step2Badge = document.getElementById('step2-badge');
    if (step1Badge) {
        step1Badge.style.background = 'var(--brand-orange)';
        step1Badge.style.color = '#fff';
    }
    if (step2Badge) {
        step2Badge.style.background = 'rgba(255,255,255,0.06)';
        step2Badge.style.color = 'var(--text-muted)';
    }
    const errorEl = document.getElementById('login-error');
    if (errorEl) errorEl.textContent = '';
};

function showLogin() {
    loginScreen.classList.remove('hidden');
    dashboardScreen.classList.add('hidden');
    if (loginError) loginError.textContent = '';
}

function showDashboard() {
    loginScreen.classList.add('hidden');
    dashboardScreen.classList.remove('hidden');
    if (typeof window.applyRoleBasedUI === 'function') {
        window.applyRoleBasedUI();
    }
}

// =======================
// WEBSITE ORDERS REVENUE TRACKER & LIVE ORDERS (REAL-TIME AUTO SYNC)
// =======================
window.cachedOrders = [];
window.knownOrderIds = new Set();
let isInitialOrdersLoaded = false;
let alarmIntervalId = null;
let isAlarmMuted = false;

let adminAudioCtx = null;
function unlockAdminAudio() {
    try {
        if (!adminAudioCtx) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (AudioCtx) adminAudioCtx = new AudioCtx();
        }
        if (adminAudioCtx && adminAudioCtx.state === 'suspended') {
            adminAudioCtx.resume();
        }
    } catch(e) {}
}
document.addEventListener('click', unlockAdminAudio);
document.addEventListener('touchstart', unlockAdminAudio);
document.addEventListener('keydown', unlockAdminAudio);

function requestNotificationPermission() {
    unlockAdminAudio();
    if ('Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission().catch(() => {});
    }
}
document.addEventListener('click', requestNotificationPermission, { once: true });
document.addEventListener('touchstart', requestNotificationPermission, { once: true });

function playLoudAlarmPulse() {
    if (isAlarmMuted) return;
    try {
        unlockAdminAudio();
        if (!adminAudioCtx) return;
        const ctx = adminAudioCtx;

        const now = ctx.currentTime;
        
        // Loud 3-Tone Escalating Kitchen Alarm (E5 -> G5 -> C6)
        const notes = [659.25, 783.99, 1046.50, 1318.51];
        notes.forEach((freq, i) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(freq, now + (i * 0.12));
            gain.gain.setValueAtTime(0.85, now + (i * 0.12));
            gain.gain.exponentialRampToValueAtTime(0.01, now + (i * 0.12) + 0.28);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now + (i * 0.12));
            osc.stop(now + (i * 0.12) + 0.3);
        });

        // Mobile Device Vibration
        try {
            if ('vibrate' in navigator) {
                navigator.vibrate([500, 150, 500, 150, 700]);
            }
        } catch(e) {}
    } catch(e) {
        console.warn('Audio play error:', e);
    }
}

function startOrderAlarmLoop() {
    if (!alarmIntervalId) {
        playLoudAlarmPulse();
        alarmIntervalId = setInterval(playLoudAlarmPulse, 3200);
    }
}

function stopOrderAlarmLoop() {
    if (alarmIntervalId) {
        clearInterval(alarmIntervalId);
        alarmIntervalId = null;
    }
}

window.muteAlarmChime = function() {
    isAlarmMuted = true;
    stopOrderAlarmLoop();
    window.showAdminToast('🔇 Order sound muted for this session', 'info');
};

window.openFirstPendingOrderModal = function() {
    const orders = window.cachedOrders || [];
    const firstPending = orders.find(o => o.status === 'pending');
    if (firstPending) {
        window.openQuickOrderModal(firstPending._id || firstPending.id);
    } else if (orders.length > 0) {
        window.openQuickOrderModal(orders[0]._id || orders[0].id);
    }
};

window.fetchAndRenderOrders = async function() {
    try {
        const res = await fetch('/api/orders');
        if (res.ok) {
            const orders = await res.json();
            const orderList = Array.isArray(orders) ? orders : [];
            
            // Check for new incoming orders
            if (isInitialOrdersLoaded) {
                const newOrders = orderList.filter(o => o._id && !window.knownOrderIds.has(String(o._id)));
                if (newOrders.length > 0) {
                    isAlarmMuted = false;
                    const latest = newOrders[0];
                    const shortId = latest._id ? String(latest._id).slice(-6).toUpperCase() : 'LW';
                    if (typeof window.showAdminToast === 'function') {
                        window.showAdminToast(`🔔 New Order #${shortId} Received from ${latest.customerName || 'Customer'}!`, 'success');
                    }

                    // Native Web Push / Notification
                    if ('Notification' in window && Notification.permission === 'granted') {
                        try {
                            new Notification(`🔔 New Order #${shortId} Received!`, {
                                body: `${latest.customerName || 'Customer'} • ₹${latest.finalTotal || latest.total} • ${latest.orderType === 'takeaway' ? 'Takeaway' : 'Delivery'}`,
                                icon: '/images/logo.png',
                                badge: '/images/logo.png'
                            });
                        } catch(e) {}
                    }
                }
            }

            // Update known IDs
            window.knownOrderIds = new Set(orderList.map(o => String(o._id)));
            isInitialOrdersLoaded = true;

            window.cachedOrders = orderList;
            const currentSearch = document.getElementById('global-search-input')?.value?.trim() || window.currentSearchQuery || '';
            renderOrdersTable(currentSearch);
            if (typeof renderOrderNotifications === 'function') renderOrderNotifications();
            if (typeof renderWebsiteRevenue === 'function') renderWebsiteRevenue();
            if (typeof renderDynamicDashboard === 'function') renderDynamicDashboard();
            if (typeof window.updateStaffOperationalKPIs === 'function') window.updateStaffOperationalKPIs();
        }
    } catch(e) {
        console.error('Failed to load orders:', e);
    }
};

window.renderOrderNotifications = function() {
    const orders = window.cachedOrders || [];
    // Active orders only: pending, accepted, dispatched. Delivered & cancelled automatically disappear!
    const activeOrders = orders.filter(o => o.status !== 'delivered' && o.status !== 'cancelled');
    const pendingOrders = activeOrders.filter(o => o.status === 'pending');

    // 🚨 Manage Top Alarm Bar and Sound Loop based on pending orders
    const alarmBar = document.getElementById('pending-orders-alarm-bar');
    const alarmBarText = document.getElementById('alarm-bar-text');
    if (pendingOrders.length > 0) {
        if (alarmBar) {
            alarmBar.style.display = 'flex';
            if (alarmBarText) {
                alarmBarText.textContent = `🚨 ${pendingOrders.length} NEW PENDING ORDER${pendingOrders.length > 1 ? 'S' : ''} WAITING!`;
            }
        }
        startOrderAlarmLoop();
    } else {
        if (alarmBar) alarmBar.style.display = 'none';
        stopOrderAlarmLoop();
    }

    const badgeEl = document.getElementById('header-notifications-badge');
    const countBadgeEl = document.getElementById('notif-unread-count') || document.getElementById('notif-active-count-badge');
    const listEl = document.getElementById('notif-list-container') || document.getElementById('notif-orders-list');

    if (badgeEl) {
        if (activeOrders.length > 0) {
            badgeEl.style.display = 'inline-flex';
            badgeEl.textContent = activeOrders.length;
            if (pendingOrders.length > 0) {
                badgeEl.style.background = '#ef4444'; // Red alert for pending orders
            } else {
                badgeEl.style.background = 'var(--brand-orange)';
            }
        } else {
            badgeEl.style.display = 'none';
        }
    }

    if (countBadgeEl) {
        countBadgeEl.textContent = `${activeOrders.length} New`;
        countBadgeEl.className = pendingOrders.length > 0 ? 'notif-badge' : 'notif-badge';
    }

    if (listEl) {
        if (activeOrders.length === 0) {
            listEl.innerHTML = `
                <div class="notif-empty" style="text-align:center; padding:32px 16px; color:var(--text-muted);">
                    <div style="font-size:32px; margin-bottom:8px;">🎉</div>
                    <div style="font-size:13.5px; font-weight:700; color:#fff; margin-bottom:2px;">All Caught Up!</div>
                    <div style="font-size:11.5px; color:var(--text-dim);">No pending or active orders right now.</div>
                </div>
            `;
            return;
        }

        listEl.innerHTML = activeOrders.map(ord => {
            const shortId = ord._id ? String(ord._id).slice(-6).toUpperCase() : 'LW-ORD';
            const status = (ord.status || 'pending').toLowerCase();
            const total = ord.finalTotal || ord.subtotal || 0;
            const itemsStr = (ord.items || []).map(it => `${it.quantity}x ${it.name}`).join(', ') || 'Items';
            const timeStr = ord.createdAt ? new Date(ord.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';

            let statusPill = `<span class="badge badge-new" style="font-size:10px;">Pending</span>`;
            let actionBtn = `
                <div style="display:flex; gap:6px;">
                    <button class="btn btn-sm btn-primary" style="padding:4px 9px; font-size:11.5px; background:#25d366; color:#000; font-weight:800;" onclick="closeOrderNotifications(); openOrderQuickModal('${ord._id}')" title="Confirm Order">✅ Actions</button>
                    <button class="btn btn-sm btn-outline" style="padding:4px 8px; font-size:11.5px; border-color:#ef4444; color:#ef4444;" onclick="closeOrderNotifications(); cancelOrderPrompt('${ord._id}')" title="Reject Order">✕</button>
                </div>
            `;
            
            if (status === 'accepted' || status === 'confirmed') {
                statusPill = `<span class="badge badge-active" style="font-size:10px;">Kitchen</span>`;
                actionBtn = `<button class="btn btn-sm btn-info" style="padding:4px 10px; font-size:11.5px; font-weight:700;" onclick="closeOrderNotifications(); openOrderQuickModal('${ord._id}')">📦 Dispatch →</button>`;
            } else if (status === 'dispatched') {
                const isTakeaway = ['takeaway', 'pickup'].includes(String(ord.orderType || '').toLowerCase());
                statusPill = `<span class="badge badge-info" style="font-size:10px;">${isTakeaway ? 'Ready for Pickup' : 'On Way'}</span>`;
                actionBtn = `<button class="btn btn-sm btn-success" style="padding:4px 10px; font-size:11.5px; font-weight:700;" onclick="closeOrderNotifications(); openOrderQuickModal('${ord._id}')">${isTakeaway ? 'Picked Up →' : 'Deliver →'}</button>`;
            }

            return `
                <div class="notif-item ${status}" style="padding:13px 16px; border-bottom:1px solid rgba(255,255,255,0.08); display:flex; flex-direction:column; gap:7px; cursor:pointer;" onclick="closeOrderNotifications(); openOrderQuickModal('${ord._id}')">
                    <!-- Top Row: Order ID, Status, Time -->
                    <div style="display:flex; justify-content:space-between; align-items:center;">
                        <div style="display:flex; align-items:center; gap:6px;">
                            <strong style="font-size:12.5px; color:#fff; font-family:monospace; background:rgba(255,255,255,0.07); padding:2px 6px; border-radius:4px;">#${shortId}</strong>
                            ${statusPill}
                        </div>
                        <span style="font-size:11px; color:#94a3b8; font-weight:500;">${timeStr}</span>
                    </div>

                    <!-- Middle Row: Customer Name & Items -->
                    <div style="font-size:12px; color:#e2e8f0; line-height:1.4;">
                        <div style="font-weight:700; color:#fff; margin-bottom:2px;">${ord.customerName || 'Customer'}</div>
                        <div style="color:#94a3b8; font-size:11.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${itemsStr}</div>
                    </div>

                    <!-- Bottom Row: Price & Action -->
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-top:2px; padding-top:6px; border-top:1px dashed rgba(255,255,255,0.08);">
                        <span style="font-size:13.5px; font-weight:800; color:var(--brand-orange, #f97316);">₹${total}</span>
                        <div onclick="event.stopPropagation();">${actionBtn}</div>
                    </div>
                </div>
            `;
        }).join('');
    }
};

window.toggleOrderNotificationsDropdown = function(e) {
    if (e) {
        e.preventDefault();
        e.stopPropagation();
    }
    const drop = document.getElementById('order-notifications-dropdown');
    const backdrop = document.getElementById('order-notifications-backdrop');
    if (drop) {
        window.renderOrderNotifications();
        if (drop.classList.contains('show')) {
            drop.classList.remove('show');
            if (backdrop) backdrop.classList.remove('show');
        } else {
            drop.classList.add('show');
            if (backdrop) backdrop.classList.add('show');
        }
    }
};

window.closeOrderNotifications = function() {
    const drop = document.getElementById('order-notifications-dropdown');
    const backdrop = document.getElementById('order-notifications-backdrop');
    if (drop) drop.classList.remove('show');
    if (backdrop) backdrop.classList.remove('show');
};

window.openAllOrdersSection = function() {
    window.closeOrderNotifications();
    window.switchSection('orders-section');
};

window.getAdminOrderStatusLabel = function(order) {
    const status = String(order?.status || 'pending').toLowerCase();
    const orderType = String(order?.orderType || '').toLowerCase();
    const isTakeaway = orderType === 'takeaway' || orderType === 'pickup';

    if (isTakeaway && status === 'dispatched') return 'READY FOR PICKUP';
    if (isTakeaway && status === 'delivered') return 'PICKED UP';
    return status.toUpperCase();
};

// =========================================================================
// ⚡ QUICK ORDER DETAILS & 1-TAP ACTION MODAL (MOBILE FIRST)
// =========================================================================
window.parseEstimatedTimeRange = function(value, isTakeaway = false) {
    const defaults = isTakeaway ? { min: 15, max: 20 } : { min: 25, max: 35 };
    const text = String(value || '');
    const rangeMatch = text.match(/(\d{1,3})\s*(?:-|–|to)\s*(\d{1,3})/i);
    const singleMatch = text.match(/\d{1,3}/);
    const min = Number(rangeMatch?.[1] || singleMatch?.[0] || defaults.min);
    const max = Number(rangeMatch?.[2] || singleMatch?.[0] || defaults.max);
    const safeMin = Math.min(240, Math.max(1, min));
    return { min: safeMin, max: Math.min(240, Math.max(safeMin, max)) };
};

window.readEstimatedTimeRange = function(minId, maxId) {
    const minInput = document.getElementById(minId);
    const maxInput = document.getElementById(maxId);
    const min = Number(minInput?.value);
    const max = Number(maxInput?.value);
    if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max > 240 || max < min) {
        window.showAdminToast('Enter valid prep time: minimum must be at least 1 and maximum must be equal to or greater than minimum.', 'warning');
        return null;
    }
    return `${min}-${max} mins`;
};

window.openOrderQuickModal = function(orderId) {
    const orders = window.cachedOrders || [];
    const ord = orders.find(o => String(o._id) === String(orderId)) || orders.find(o => String(o.id) === String(orderId));
    if (!ord) {
        showToast('Order details not found in cache.', 'error');
        return;
    }

    window.currentQuickOrderId = ord._id || ord.id;

    const shortId = ord._id ? String(ord._id).slice(-6).toUpperCase() : 'LW-ORD';
    const status = (ord.status || 'pending').toLowerCase();
    const formattedTime = ord.createdAt ? new Date(ord.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
    const formattedDate = ord.createdAt ? new Date(ord.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '';
    const isTakeaway = ['takeaway', 'pickup'].includes(String(ord.orderType || '').toLowerCase());
    const orderType = (ord.orderType || 'Delivery').toUpperCase();

    // 1. Header
    const idTitle = document.getElementById('quick-order-id-title');
    if (idTitle) idTitle.textContent = `#${shortId}`;

    const badgeEl = document.getElementById('quick-order-status-badge');
    if (badgeEl) {
        badgeEl.textContent = window.getAdminOrderStatusLabel(ord);
        badgeEl.className = `badge ${status === 'delivered' ? 'badge-open' : (status === 'cancelled' ? 'badge-closed' : (status === 'accepted' || status === 'confirmed' ? 'badge-active' : (status === 'dispatched' ? 'badge-info' : 'badge-new')))}`;
    }

    const timeTypeEl = document.getElementById('quick-order-time-type');
    if (timeTypeEl) timeTypeEl.textContent = `${formattedDate} • ${formattedTime} • ${orderType}`;

    // 1.1 Order Type Quick Switcher Buttons Active State & Dispatch Lock
    const isDispatchedOrDone = (status === 'dispatched' || status === 'delivered' || status === 'cancelled');
    const deliveryChargeEditor = document.getElementById('quick-delivery-charge-editor');
    const deliveryChargeInput = document.getElementById('quick-edit-delivery-charge');
    if (deliveryChargeEditor) {
        deliveryChargeEditor.style.display = status !== 'pending' && !isTakeaway && !isDispatchedOrDone ? 'block' : 'none';
    }
    if (deliveryChargeInput) deliveryChargeInput.value = Number(ord.deliveryCharge || 0);
    window.previewQuickDeliveryCharge();

    const hintEl = document.getElementById('quick-order-type-hint');
    if (hintEl) {
        hintEl.textContent = isDispatchedOrDone ? '🔒 Locked (Rider Assigned / Out for Delivery)' : '⚡ Instant Bill Recalculation';
        hintEl.style.color = isDispatchedOrDone ? '#f59e0b' : '#38bdf8';
    }

    const delBtn = document.getElementById('toggle-type-delivery-btn');
    const takeBtn = document.getElementById('toggle-type-takeaway-btn');
    if (delBtn) {
        delBtn.className = 'order-type-switch-btn' + (!isTakeaway ? ' active-delivery' : '');
        delBtn.style.opacity = isDispatchedOrDone ? '0.6' : '1';
        delBtn.style.cursor = isDispatchedOrDone ? 'not-allowed' : 'pointer';
    }
    if (takeBtn) {
        takeBtn.className = 'order-type-switch-btn' + (isTakeaway ? ' active-takeaway' : '');
        takeBtn.style.opacity = isDispatchedOrDone ? '0.6' : '1';
        takeBtn.style.cursor = isDispatchedOrDone ? 'not-allowed' : 'pointer';
    }

    // 2. Primary Workflow Action Card
    const actionCard = document.getElementById('quick-order-primary-action-card');
    if (actionCard) {
        if (status === 'pending') {
            const subtotal = Number(ord.subtotal || ord.finalTotal || 0);
            const discount = Number(ord.discount || 0);
            const isTakeaway = (ord.orderType === 'takeaway');
            const currentDelCharge = isTakeaway ? 0 : Number(ord.deliveryCharge || 0);
            const currentFinalTotal = Math.max(0, subtotal - discount + currentDelCharge);
            const estimateRange = window.parseEstimatedTimeRange(ord.estimatedTime, isTakeaway);

            actionCard.innerHTML = `
                <div style="background:rgba(37,211,102,0.08); border:1.5px solid rgba(37,211,102,0.35); border-radius:14px; padding:16px;">
                    <div style="font-weight:900; font-size:13.5px; color:#25d366; margin-bottom:12px; text-align:center;">
                        ⚡ STEP 1: ${isTakeaway ? 'REVIEW & ACCEPT TAKEAWAY ORDER' : 'SET DELIVERY CHARGE & ACCEPT ORDER'}
                    </div>
                    
                    <!-- Pricing Calculation Box -->
                    <div style="background:rgba(0,0,0,0.35); border:1px solid rgba(255,255,255,0.08); border-radius:10px; padding:12px; margin-bottom:12px;">
                        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; font-size:12.5px;">
                            <span style="color:#94a3b8;">Items Subtotal:</span>
                            <strong style="color:#fff;" id="quick-subtotal-val">₹${subtotal}</strong>
                        </div>

                        ${isTakeaway ? `
                        <!-- Takeaway: No delivery charge row, show pickup badge instead -->
                        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; font-size:12.5px;">
                            <span style="color:#94a3b8;">Order Type:</span>
                            <span style="background:rgba(56,189,248,0.15); border:1px solid rgba(56,189,248,0.35); color:#38bdf8; font-weight:800; font-size:11px; padding:3px 10px; border-radius:20px;">🛍️ TAKEAWAY — No Delivery Fee</span>
                        </div>
                        ` : `
                        <!-- Delivery: Show editable delivery charge -->
                        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; gap:10px;">
                            <label style="color:var(--brand-orange); font-weight:800; font-size:13px; margin:0; display:flex; align-items:center; gap:4px;">
                                <span>🛵 Delivery Charge (₹):</span>
                            </label>
                            <input type="number" id="quick-del-charge-input" class="form-control" style="width:110px; text-align:right; font-weight:900; font-size:15px; padding:6px 10px; color:#fff; background:#1e1e28; border:1.5px solid var(--brand-orange); border-radius:8px;" value="${currentDelCharge}" min="0" oninput="window.recalcQuickDelCharge('${ord._id}')">
                        </div>
                        `}

                        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; gap:10px;">
                            <label for="quick-accept-discount-input" style="color:#22c55e; font-weight:800; font-size:13px; margin:0;">🏷️ Discount (₹):</label>
                            <input type="number" id="quick-accept-discount-input" class="form-control" style="width:110px; text-align:right; font-weight:900; font-size:15px; padding:6px 10px; color:#22c55e; background:#1e1e28; border:1.5px solid rgba(34,197,94,0.55); border-radius:8px;" value="${discount}" min="0" oninput="window.recalcQuickDelCharge('${ord._id}')">
                        </div>
                        <input type="text" id="quick-accept-discount-reason" class="form-control" maxlength="300" placeholder="Reason for discount (required when changing it)" style="margin-bottom:10px; font-size:12px; padding:7px 10px;">

                        <div style="display:flex; justify-content:space-between; align-items:center; padding-top:8px; border-top:1px dashed rgba(255,255,255,0.1); font-size:14px;">
                            <span style="color:#fff; font-weight:800;">Grand Total Payable:</span>
                            <strong style="color:var(--brand-gold); font-size:18px;" id="quick-grand-total-val">₹${currentFinalTotal}</strong>
                        </div>
                    </div>

                    <div id="quick-accept-payment-panel" style="margin-bottom:14px; padding:12px; background:rgba(0,0,0,0.2); border:1px solid rgba(255,255,255,0.08); border-radius:10px;">
                        <div style="font-size:12px; font-weight:800; color:#fbbf24; margin-bottom:8px;">💰 Payment received before acceptance</div>
                        <label style="display:flex; align-items:center; gap:8px; margin-bottom:8px; font-size:12px; color:#e2e8f0;">
                            <input type="radio" name="quick-accept-payment-choice" value="collect" checked onchange="window.onAcceptPaymentChoiceChanged('quick-accept-payment-panel')">
                            Collect remaining amount on delivery / pickup
                        </label>
                        <label style="display:flex; align-items:center; gap:8px; margin-bottom:8px; font-size:12px; color:#e2e8f0;">
                            <input type="radio" name="quick-accept-payment-choice" value="partial" onchange="window.onAcceptPaymentChoiceChanged('quick-accept-payment-panel')">
                            Partial payment / advance received
                        </label>
                        <input type="number" data-accept-payment-amount min="0" step="0.01" class="form-control" placeholder="Total received so far (₹)" style="display:none; margin:0 0 8px 24px; width:calc(100% - 24px); padding:8px;">
                        <label style="display:flex; align-items:center; gap:8px; margin-bottom:8px; font-size:12px; color:#e2e8f0;">
                            <input type="radio" name="quick-accept-payment-choice" value="prepaid" onchange="window.onAcceptPaymentChoiceChanged('quick-accept-payment-panel')">
                            ✅ Already paid in full (customer owes ₹0)
                        </label>
                        <label style="display:flex; align-items:center; gap:8px; font-size:11px; color:#94a3b8;">
                            Method received
                            <select data-accept-payment-method class="form-control" style="max-width:130px; padding:6px;">
                                <option value="cash">Cash</option>
                                <option value="upi">UPI</option>
                                <option value="other">Other</option>
                            </select>
                        </label>
                    </div>

                    <!-- Prep Time Input -->
                    <div style="margin-bottom:14px;">
                        <label style="font-size:11.5px; font-weight:700; color:#94a3b8; margin-bottom:4px; display:block;">⏱️ Estimated ${isTakeaway ? 'Prep / Pickup' : 'Prep / Delivery'} Time</label>
                        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
                            <label style="font-size:11px; color:#94a3b8;">Min (mins)<input type="number" id="quick-est-time-min" class="form-control" min="1" max="240" step="1" value="${estimateRange.min}" style="margin-top:4px; padding:8px 10px; color:#fff; background:#1e1e28; border-radius:8px; border:1px solid rgba(255,255,255,0.1);"></label>
                            <label style="font-size:11px; color:#94a3b8;">Max (mins)<input type="number" id="quick-est-time-max" class="form-control" min="1" max="240" step="1" value="${estimateRange.max}" style="margin-top:4px; padding:8px 10px; color:#fff; background:#1e1e28; border-radius:8px; border:1px solid rgba(255,255,255,0.1);"></label>
                        </div>
                    </div>

                    <div style="display:flex; gap:10px;">
                        <button type="button" class="btn btn-primary" style="flex:2; background:#25d366; color:#000; font-weight:900; font-size:14px; padding:12px; border-radius:10px; box-shadow:0 4px 15px rgba(37,211,102,0.35);" onclick="window.confirmQuickOrder('${ord._id}')">
                            ✅ Accept & Confirm Order
                        </button>
                        <button type="button" class="btn btn-outline" style="flex:1; border-color:#ef4444; color:#ef4444; font-weight:800; font-size:13px; padding:12px; border-radius:10px;" onclick="closeModal('order-quick-modal'); cancelOrderPrompt('${ord._id}');">
                            ✕ Reject
                        </button>
                    </div>
                </div>
            `;
            const acceptDiscountReason = document.getElementById('quick-accept-discount-reason');
            if (acceptDiscountReason) acceptDiscountReason.value = ord.discountReason || '';
            window.initializeAcceptPaymentChoices(ord, 'quick-accept-payment-panel');
        } else if (status === 'accepted' || status === 'confirmed' || status === 'preparing') {
            const isTakeaway = ['takeaway', 'pickup'].includes(String(ord.orderType || '').toLowerCase());
            if (isTakeaway) {
                actionCard.innerHTML = `
                    <div style="background:rgba(245,158,11,0.1); border:1.5px solid rgba(245,158,11,0.35); border-radius:14px; padding:16px; text-align:center;">
                        <div style="font-weight:900; font-size:14px; color:#fbbf24; margin-bottom:12px;">⚡ STEP 2: FOOD PACKED & READY FOR PICKUP?</div>
                        <button type="button" class="btn btn-primary" style="width:100%; background:linear-gradient(135deg, #f59e0b, #d97706); color:#000; font-weight:900; font-size:14px; padding:13px; border-radius:10px; box-shadow:0 4px 15px rgba(245,158,11,0.4);" onclick="closeModal('order-quick-modal'); window.markTakeawayReady('${ord._id}');">
                            🛍️ Mark Ready for Pickup & Notify Customer →
                        </button>
                        <button type="button" class="btn btn-primary" style="width:100%; margin-top:8px; background:linear-gradient(135deg, #10b981, #059669); color:#000; font-weight:900; font-size:13px; padding:11px;" onclick="closeModal('order-quick-modal'); window.markOrderCompletedDirect('${ord._id}');">
                            ✅ Already handed over? Mark Picked Up & Complete
                        </button>
                        <button type="button" class="btn btn-outline" style="width:100%; margin-top:8px; border-color:#ef4444; color:#f87171; font-weight:800;" onclick="cancelOrderPrompt('${ord._id}')">Cancel before dispatch</button>
                    </div>
                `;
            } else {
                actionCard.innerHTML = `
                    <div style="background:rgba(59,130,246,0.1); border:1.5px solid rgba(59,130,246,0.35); border-radius:14px; padding:16px; text-align:center;">
                        <div style="font-weight:900; font-size:14px; color:#60a5fa; margin-bottom:12px;">⚡ STEP 2: ASSIGN RIDER, THEN DISPATCH</div>
                        ${ord.deliveryBoy?.name ? `<div style="margin-bottom:12px; padding:9px; background:rgba(16,185,129,0.1); border:1px solid rgba(16,185,129,0.3); border-radius:8px; color:#a7f3d0; font-size:12px; line-height:1.45;">Assigned: <strong>${ord.deliveryBoy.name}</strong> (+91 ${ord.deliveryBoy.phone || 'N/A'})<br>Rider earning: <strong>₹${Number(ord.deliveryBoy.earning || 0).toLocaleString('en-IN')}</strong></div>` : ''}
                        <div style="display:flex; gap:10px;">
                            <button type="button" class="btn btn-primary" style="flex:1; background:linear-gradient(135deg, #3b82f6, #2563eb); color:#fff; font-weight:900; font-size:13px; padding:13px 8px; border-radius:10px;" onclick="closeModal('order-quick-modal'); openDispatchModal('${ord._id}');">
                                🛵 ${ord.deliveryBoy?.name ? 'Change Delivery Boy' : 'Assign Delivery Boy'}
                            </button>
                            <button type="button" class="btn btn-primary" style="flex:1; background:linear-gradient(135deg, #10b981, #059669); color:#fff; font-weight:900; font-size:13px; padding:13px 8px; border-radius:10px;" onclick="markOrderDispatched('${ord._id}');">
                                📦 Mark Dispatched
                            </button>
                        </div>
                        <button type="button" class="btn btn-primary" style="width:100%; margin-top:8px; background:linear-gradient(135deg, #10b981, #059669); color:#000; font-weight:900; font-size:13px; padding:11px;" onclick="closeModal('order-quick-modal'); window.markOrderCompletedDirect('${ord._id}');">
                            ✅ Already delivered? Mark Delivered & Complete
                        </button>
                        <button type="button" class="btn btn-outline" style="width:100%; margin-top:10px; border-color:#ef4444; color:#f87171; font-weight:800;" onclick="cancelOrderPrompt('${ord._id}')">Cancel before rider starts delivery</button>
                    </div>
                `;
            }
        } else if (status === 'dispatched') {
            const isTakeaway = ['takeaway', 'pickup'].includes(String(ord.orderType || '').toLowerCase());
            if (isTakeaway) {
                actionCard.innerHTML = `
                    <div style="background:rgba(16,185,129,0.1); border:1.5px solid rgba(16,185,129,0.35); border-radius:14px; padding:14px 12px; text-align:center; box-sizing:border-box; overflow:hidden;">
                        <div style="font-weight:900; font-size:13px; color:#34d399; margin-bottom:4px;">⚡ STEP 3: WAITING FOR PICKUP</div>
                        <div style="font-size:11.5px; color:#cbd5e1; margin-bottom:10px;">Customer notified to collect order from Littiwale counter</div>
                        <div style="display:flex; flex-direction:column; gap:8px;">
                            <button type="button" class="btn btn-primary" style="width:100%; background:#10b981; color:#000; font-weight:900; font-size:13.5px; padding:12px 10px; border-radius:10px; white-space:normal; line-height:1.2;" onclick="closeModal('order-quick-modal'); directUpdateOrderStatus('${ord._id}', 'delivered'); setTimeout(() => sendCustomerDeliveredWhatsApp('${ord._id}'), 500);">
                                ✅ Mark Picked Up & Completed
                            </button>
                            <button type="button" class="btn btn-secondary" style="width:100%; background:rgba(37,211,102,0.15); border:1px solid #25d366; color:#4ade80; font-weight:800; font-size:12.5px; padding:9px 10px; border-radius:10px; display:inline-flex; align-items:center; justify-content:center; gap:6px; white-space:normal; line-height:1.2;" onclick="sendTakeawayReadyWhatsApp('${ord._id}')">
                                <span>💬 Re-Send WhatsApp Pickup Alert</span>
                            </button>
                        </div>
                    </div>
                `;
            } else {
                const riderName = ord.deliveryBoy?.name || ord.assignedDeliveryBoy?.name || ord.deliveryBoyName || 'Rider';
                const riderPhone = ord.deliveryBoy?.phone || ord.assignedDeliveryBoy?.phone || ord.deliveryBoyPhone || '';
                actionCard.innerHTML = `
                    <div style="background:rgba(16,185,129,0.1); border:1.5px solid rgba(16,185,129,0.35); border-radius:14px; padding:14px 12px; text-align:center; box-sizing:border-box; overflow:hidden;">
                        <div style="font-weight:900; font-size:13px; color:#34d399; margin-bottom:4px;">⚡ STEP 3: ORDER OUT FOR DELIVERY</div>
                        ${riderPhone ? `<div style="font-size:11.5px; color:#cbd5e1; margin-bottom:10px;">Assigned Rider: <strong>${riderName}</strong> (<a href="tel:${riderPhone}" style="color:#38bdf8; text-decoration:none;">📞 ${riderPhone}</a>)<br>Rider earning: <strong style="color:#34d399;">₹${Number(ord.deliveryBoy?.earning || 0).toLocaleString('en-IN')}</strong></div>` : '<div style="margin-bottom:8px;"></div>'}
                        <div style="display:flex; flex-direction:column; gap:8px;">
                            <button type="button" class="btn btn-secondary" style="width:100%; background:rgba(59,130,246,0.15); border:1px solid #3b82f6; color:#60a5fa; font-weight:800; font-size:12.5px; padding:9px 10px; border-radius:10px;" onclick="closeModal('order-quick-modal'); openDispatchModal('${ord._id}');">
                                🛵 Change Delivery Boy
                            </button>
                            <button type="button" class="btn btn-primary" style="width:100%; background:#10b981; color:#000; font-weight:900; font-size:13.5px; padding:12px 10px; border-radius:10px; white-space:normal; line-height:1.2;" onclick="closeModal('order-quick-modal'); directUpdateOrderStatus('${ord._id}', 'delivered'); setTimeout(() => sendCustomerDeliveredWhatsApp('${ord._id}'), 500);">
                                🎉 Mark Order Delivered (Completed)
                            </button>
                            <button type="button" class="btn btn-secondary" style="width:100%; background:rgba(37,211,102,0.15); border:1px solid #25d366; color:#4ade80; font-weight:800; font-size:12.5px; padding:9px 10px; border-radius:10px; display:inline-flex; align-items:center; justify-content:center; gap:6px; white-space:normal; line-height:1.2;" onclick="sendCustomerDeliveredWhatsApp('${ord._id}')">
                                <span>💬 Send WhatsApp Thank You Note</span>
                            </button>
                        </div>
                    </div>
                `;
            }
        } else if (status === 'delivered') {
            actionCard.innerHTML = `
                <div style="background:rgba(16,185,129,0.08); border:1.5px solid rgba(16,185,129,0.3); border-radius:14px; padding:14px 12px; text-align:center; box-sizing:border-box; overflow:hidden;">
                    <div style="color:#34d399; font-weight:800; font-size:13px; margin-bottom:8px;">${['takeaway', 'pickup'].includes(String(ord.orderType || '').toLowerCase()) ? '🎉 Order Picked Up & Completed' : '🎉 Order Completed & Delivered'}</div>
                    <button type="button" class="btn btn-primary" style="width:100%; background:#25d366; color:#000; font-weight:900; font-size:13px; padding:11px 10px; border-radius:10px; display:inline-flex; align-items:center; justify-content:center; gap:6px; white-space:normal; line-height:1.2;" onclick="sendCustomerDeliveredWhatsApp('${ord._id}')">
                        <span>📲 Send WhatsApp Review & Thank You</span>
                    </button>
                </div>
            `;
        } else {
            actionCard.innerHTML = `
                <div style="background:rgba(239,68,68,0.1); border:1px solid rgba(239,68,68,0.3); border-radius:12px; padding:12px; text-align:center; color:#f87171; font-weight:800; font-size:13.5px;">
                    ✕ Order Cancelled
                </div>
            `;
        }
    }

    const quickActionFooter = document.getElementById('quick-order-action-footer');
    if (actionCard && quickActionFooter) {
        quickActionFooter.replaceChildren(...Array.from(actionCard.querySelectorAll('button')));
    }

    // 3. Customer Info
    const custName = ord.customerName || 'Customer';
    const targetPhone = ord.whatsappPhone || ord.customerPhone || '';
    const rawPhone = targetPhone.replace(/\D/g, '').slice(-10);
    const isTakeawayOrd = (ord.orderType === 'takeaway' || ord.orderType === 'pickup');
    const isDineinOrd = (ord.orderType === 'dinein');
    const rawAddrStr = (ord.customerAddress || ord.deliveryAddress || ord.address || '').trim();
    const fullAddress = isTakeawayOrd
        ? '🛍️ Counter Takeaway / Self-Pickup'
        : (isDineinOrd ? '🍽️ Dine-In at Restaurant' : (rawAddrStr && !rawAddrStr.toLowerCase().includes('takeaway') && !rawAddrStr.toLowerCase().includes('pickup') ? rawAddrStr : 'Barbil'));

    const nameEl = document.getElementById('quick-cust-name');
    if (nameEl) nameEl.textContent = custName;

    const callBtn = document.getElementById('quick-cust-call-btn');
    if (callBtn) {
        if (targetPhone) {
            callBtn.href = `tel:${targetPhone}`;
            callBtn.style.display = 'inline-flex';
        } else {
            callBtn.style.display = 'none';
        }
    }

    const waBtn = document.getElementById('quick-cust-wa-btn');
    if (waBtn) {
        if (rawPhone) {
            waBtn.removeAttribute('href');
            waBtn.removeAttribute('target');
            waBtn.onclick = function(e) {
                e.preventDefault();
                e.stopPropagation();
                window.openWhatsAppQuickModal(ord._id);
            };
            waBtn.style.display = 'inline-flex';
            waBtn.style.cursor = 'pointer';
        } else {
            waBtn.style.display = 'none';
        }
    }

    const addrEl = document.getElementById('quick-cust-address');
    if (addrEl) addrEl.textContent = fullAddress;

    // Special Instructions / Customer Notes
    const notesText = (ord.notes || ord.deliveryNotes || ord.restaurantNote || '').trim();
    const notesWrap = document.getElementById('quick-order-notes-wrap');
    const notesEl = document.getElementById('quick-order-notes-text');
    if (notesWrap && notesEl) {
        if (notesText) {
            notesWrap.style.display = 'block';
            notesEl.textContent = notesText;
        } else {
            notesWrap.style.display = 'none';
            notesEl.textContent = '';
        }
    }

    // 4. Items List
    const itemsListEl = document.getElementById('quick-order-items-list');
    if (itemsListEl) {
        const items = ord.items || [];
        if (items.length === 0) {
            itemsListEl.innerHTML = '<div style="color:var(--text-dim); font-size:12px; text-align:center;">Custom Items</div>';
        } else {
            itemsListEl.innerHTML = items.map(it => window.formatAdminOrderItemRow(it)).join('');
        }
    }

    // 5. Bill Summary Breakdown (Subtotal + Delivery Fee + Discount = Grand Total)
    const summarySubtotalEl = document.getElementById('quick-summary-subtotal');
    const summaryDelFeeEl = document.getElementById('quick-summary-del-fee');
    const summaryDiscountEl = document.getElementById('quick-summary-discount');
    const summaryDiscountRow = document.getElementById('quick-summary-discount-row');
    const grandTotalEl = document.getElementById('quick-order-grand-total');

    const ordSubtotal = Number(ord.subtotal || 0);
    const ordDelFee = Number(ord.deliveryCharge || 0);
    const ordDiscount = Number(ord.discount || 0);
    const ordGrandTotal = Number(ord.finalTotal || ord.total || ordSubtotal + ordDelFee - ordDiscount);
    const hasPaymentHistory = Array.isArray(ord.paymentTransactions) && ord.paymentTransactions.length > 0;
    const storedPaid = Number(ord.amountPaid || 0);
    const ordPaid = Math.max(0, storedPaid || (!hasPaymentHistory && ord.paymentCollectedByStore ? ordGrandTotal : 0));
    const refunded = Math.max(0, Number(ord.amountRefunded || 0));
    const ordDue = Math.max(0, ordGrandTotal - ordPaid);

    if (summarySubtotalEl) summarySubtotalEl.textContent = `₹${ordSubtotal}`;
    if (summaryDelFeeEl) {
        const isTakeawayOrder = (ord.orderType === 'takeaway');
        summaryDelFeeEl.textContent = isTakeawayOrder ? '₹0 (Takeaway)' : (ordDelFee > 0 ? `+₹${ordDelFee}` : '₹0 (Free)');
        summaryDelFeeEl.style.color = isTakeawayOrder ? '#38bdf8' : (ordDelFee > 0 ? 'var(--brand-orange)' : '#22c55e');
    }
    if (summaryDiscountRow && summaryDiscountEl) {
        if (ordDiscount > 0) {
            summaryDiscountRow.style.display = 'flex';
            summaryDiscountEl.textContent = `-₹${ordDiscount}`;
        } else {
            summaryDiscountRow.style.display = 'none';
        }
    }
    if (grandTotalEl) grandTotalEl.textContent = `₹${ordGrandTotal}`;
    const paidEl = document.getElementById('quick-summary-paid');
    const dueEl = document.getElementById('quick-summary-due');
    if (paidEl) paidEl.textContent = refunded > 0 ? `₹${ordPaid} (₹${refunded} refunded)` : `₹${ordPaid}`;
    if (dueEl) dueEl.textContent = status === 'cancelled' ? 'Cancelled' : (ordPaid > ordGrandTotal ? `₹0 (₹${ordPaid - ordGrandTotal} credit)` : `₹${ordDue}`);

    const paymentTools = document.getElementById('quick-payment-tools');
    if (paymentTools) paymentTools.style.display = status === 'cancelled' ? 'none' : 'grid';
    const refundTools = document.getElementById('quick-refund-tools');
    if (refundTools) refundTools.style.display = status === 'cancelled' && ordPaid > refunded ? 'grid' : 'none';
    const refundAmountInput = document.getElementById('quick-refund-amount');
    if (refundAmountInput) refundAmountInput.placeholder = `Max ₹${Math.max(0, ordPaid - refunded)}`;
    const discountTools = document.getElementById('quick-discount-tools');
    if (discountTools) discountTools.style.display = ['cancelled', 'dispatched', 'delivered'].includes(status) ? 'none' : 'grid';
    const paymentAmountInput = document.getElementById('quick-payment-amount');
    if (paymentAmountInput) paymentAmountInput.value = '';
    const discountInput = document.getElementById('quick-discount-input');
    if (discountInput) discountInput.value = ordDiscount;
    const discountReasonInput = document.getElementById('quick-discount-reason');
    if (discountReasonInput) discountReasonInput.value = ord.discountReason || '';
    const discountHistoryEl = document.getElementById('quick-discount-history');
    if (discountHistoryEl) {
        let discountHistory = ord.discountHistory || [];
        if (typeof discountHistory === 'string') {
            try { discountHistory = JSON.parse(discountHistory); } catch (error) { discountHistory = []; }
        }
        discountHistoryEl.textContent = Array.isArray(discountHistory) && discountHistory.length
            ? `Discount history: ${discountHistory.slice(-4).reverse().map(entry => `₹${entry.previousDiscount || 0} → ₹${entry.discount || 0} (${entry.reason || 'No reason'})`).join(' • ')}`
            : 'No discount changes recorded.';
    }
    const paymentHistoryEl = document.getElementById('quick-payment-history');
    if (paymentHistoryEl) {
        let transactions = ord.paymentTransactions || [];
        if (typeof transactions === 'string') {
            try { transactions = JSON.parse(transactions); } catch (error) { transactions = []; }
        }
        let refunds = ord.refundTransactions || [];
        if (typeof refunds === 'string') {
            try { refunds = JSON.parse(refunds); } catch (error) { refunds = []; }
        }
        const history = [
            ...(Array.isArray(transactions) ? transactions.map(entry => ({ ...entry, historyType: 'payment' })) : []),
            ...(Array.isArray(refunds) ? refunds.map(entry => ({ ...entry, historyType: 'refund' })) : [])
        ].sort((left, right) => new Date(left.recordedAt || 0) - new Date(right.recordedAt || 0));
        paymentHistoryEl.textContent = history.length
            ? `Payment history: ${history.slice(-6).reverse().map(entry => {
                const amount = Number(entry.amount || 0);
                const date = entry.recordedAt ? new Date(entry.recordedAt).toLocaleString() : '';
                const sign = entry.historyType === 'refund' || amount < 0 ? '-' : (amount > 0 ? '+' : '');
                return `${sign}₹${Math.abs(amount)} ${entry.historyType === 'refund' ? 'refund' : (entry.method || '')} ${entry.note || entry.reason ? `(${entry.note || entry.reason})` : ''} ${date}`.trim();
            }).join(' • ')}`
            : 'No payment entries recorded yet.';
    }

    // 6. Secondary Tool Buttons Setup
    const printKotBtn = document.getElementById('quick-print-kot-btn');
    if (printKotBtn) {
        printKotBtn.onclick = () => window.openThermalKotModal(ord);
    }
    const printBillBtn = document.getElementById('quick-print-bill-btn');
    if (printBillBtn) {
        printBillBtn.onclick = () => window.openA4InvoiceModal(ord);
    }

    openModal('order-quick-modal');
};

window.previewQuickDeliveryCharge = function() {
    const input = document.getElementById('quick-edit-delivery-charge');
    const preview = document.getElementById('quick-edit-delivery-charge-preview');
    const orderId = window.currentQuickOrderId;
    const order = (window.cachedOrders || []).find(item => String(item._id) === String(orderId)) ||
        (window.cachedOrders || []).find(item => String(item.id) === String(orderId));
    if (!input || !preview || !order) return;

    const charge = Number(input.value);
    if (!input.value.trim() || !Number.isFinite(charge) || charge < 0) {
        preview.textContent = 'Enter a valid delivery charge (₹0 or more).';
        return;
    }
    const storedSubtotal = Number(order.subtotal);
    const subtotal = Number.isFinite(storedSubtotal) && order.subtotal !== null && order.subtotal !== ''
        ? storedSubtotal
        : Math.max(0, Number(order.finalTotal || order.total || 0) - Number(order.deliveryCharge || 0) + Number(order.discount || 0));
    const discount = Number(order.discount || 0);
    preview.textContent = `Updated order total: ₹${Math.max(0, subtotal - discount + charge)}`;
};

window.formatAdminWaBillBreakdown = function(order, overrides = {}) {
    const isTakeaway = overrides.isTakeaway !== undefined
        ? Boolean(overrides.isTakeaway)
        : ['takeaway', 'pickup'].includes(String(order?.orderType || '').toLowerCase());
    const subtotal = overrides.subtotal !== undefined
        ? Number(overrides.subtotal || 0)
        : Number(order?.subtotal || order?.finalTotal || 0);
    const discount = overrides.discount !== undefined
        ? Number(overrides.discount || 0)
        : Number(order?.discount || 0);
    const delCharge = isTakeaway
        ? 0
        : (overrides.deliveryCharge !== undefined ? Number(overrides.deliveryCharge || 0) : Number(order?.deliveryCharge || 0));
    const finalTotal = overrides.finalTotal !== undefined
        ? Number(overrides.finalTotal || 0)
        : Math.max(0, subtotal - discount + delCharge);

    const paymentDetails = window.getStoredOrderPaymentDetails({
        ...order,
        finalTotal,
        total: finalTotal
    });
    const paymentNote = paymentDetails.status === 'paid'
        ? `Paid ₹${paymentDetails.paid} ✅`
        : paymentDetails.paid > 0
            ? `₹${paymentDetails.paid} received, ₹${paymentDetails.due} due`
            : `₹${paymentDetails.due} due (${order?.paymentMethod || 'COD'})`;

    return {
        isTakeaway,
        subtotal,
        discount,
        delCharge,
        finalTotal,
        paymentDetails,
        paymentNote,
        text: `*💰 Bill Breakdown:*\n` +
              `• Food Items Subtotal: ₹${subtotal}\n` +
              (discount > 0 ? `• Discount: -₹${discount}\n` : '') +
              (isTakeaway ? `• Delivery Charge: ₹0 (Self Pickup)\n` : `• Delivery Charge: ₹${delCharge}\n`) +
              `*👉 Grand Total: ₹${finalTotal} (${paymentNote})*`
    };
};

window.sendOrderBillUpdateWhatsApp = function(order, updateReasonText = '') {
    if (!order) return;
    const targetPhone = order.whatsappPhone || order.customerPhone || '';
    const cleanPhone = String(targetPhone).replace(/\D/g, '').slice(-10);
    if (!/^\d{10}$/.test(cleanPhone)) return;

    const shortId = String(order._id || order.orderId || 'ORD').slice(-6).toUpperCase();
    const custName = order.customerName || 'Customer';
    const itemsList = (order.items || []).map(it => window.formatAdminWaOrderItem(it)).join('\n') || '• Order Items';
    const bill = window.formatAdminWaBillBreakdown(order);
    const baseUrl = typeof window.getFrontendBaseUrl === 'function'
        ? window.getFrontendBaseUrl()
        : ((window.cachedStoreSettings && window.cachedStoreSettings[0]?.canonicalUrl) ? window.cachedStoreSettings[0].canonicalUrl.replace(/\/+$/, '') : 'https://littiwale.co.in');
    const trackingLink = `${baseUrl}/track.html?id=${order._id || order.orderId}`;

    const modeBlock = bill.isTakeaway
        ? `*📍 Pickup Location:* ${window.CLOUD_KITCHEN_PICKUP_ADDRESS}\n*🗺️ Google Maps Directions:* ${window.CLOUD_KITCHEN_MAP_URL}`
        : `*📍 Delivery Address:* ${order.customerAddress || order.deliveryAddress || order.address || 'Barbil'}`;

    const msg = `*🧾 ORDER BILL UPDATED — LITTIWALE BARBIL*\n\n` +
                `Hi *${custName}*,\n` +
                `Your order *#${shortId}* bill has been updated${updateReasonText ? ` (${updateReasonText})` : ''}.\n\n` +
                `${modeBlock}\n\n` +
                `*📋 Order Items:*\n${itemsList}\n\n` +
                `${bill.text}\n\n` +
                `*🔴 Live Tracking & Bill:* ${trackingLink}\n\n` +
                `*— Team Littiwale Barbil*`;

    window.openWhatsAppMessage(`91${cleanPhone}`, msg);
};

window.saveQuickDeliveryCharge = async function() {
    const orderId = window.currentQuickOrderId;
    const order = (window.cachedOrders || []).find(item => String(item._id) === String(orderId)) ||
        (window.cachedOrders || []).find(item => String(item.id) === String(orderId));
    const input = document.getElementById('quick-edit-delivery-charge');
    const deliveryCharge = Number(input?.value);
    if (!order || !input?.value.trim() || !Number.isFinite(deliveryCharge) || deliveryCharge < 0) {
        window.showAdminToast('Enter a valid delivery charge (₹0 or more)', 'warning');
        return;
    }

    const status = String(order.status || 'pending').toLowerCase();
    if (['dispatched', 'delivered', 'cancelled'].includes(status)) {
        window.showAdminToast('Delivery charge cannot be changed after dispatch or completion', 'warning');
        return;
    }
    if (['takeaway', 'pickup'].includes(String(order.orderType || '').toLowerCase())) {
        window.showAdminToast('Switch the order to delivery before setting a delivery charge', 'warning');
        return;
    }

    const storedSubtotal = Number(order.subtotal);
    const subtotal = Number.isFinite(storedSubtotal) && order.subtotal !== null && order.subtotal !== ''
        ? storedSubtotal
        : Math.max(0, Number(order.finalTotal || order.total || 0) - Number(order.deliveryCharge || 0) + Number(order.discount || 0));
    const discount = Number(order.discount || 0);
    const finalTotal = Math.max(0, subtotal - discount + deliveryCharge);
    const authPin = sessionStorage.getItem('adminPin') || localStorage.getItem('adminPin') || '1234';
    try {
        const response = await fetch(`${API_URL}/orders/${order._id || order.id}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'x-admin-pin': authPin,
                'x-pin': authPin
            },
            body: JSON.stringify({ deliveryCharge, finalTotal })
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || 'Could not update delivery charge');

        Object.assign(order, { deliveryCharge, finalTotal, total: finalTotal, subtotal });
        window.showAdminToast('Delivery charge updated! Sending email & opening WhatsApp update.', 'success');
        window.sendOrderBillUpdateWhatsApp(order, `Delivery Charge: ₹${deliveryCharge}`);
        window.openOrderQuickModal(order._id || order.id);
        window.fetchAndRenderOrders();
    } catch (error) {
        window.showAdminToast(error.message || 'Could not update delivery charge', 'error');
    }
};

window.recalcQuickDelCharge = function(orderId) {
    const orders = window.cachedOrders || [];
    const ord = orders.find(o => String(o._id) === String(orderId)) || orders.find(o => String(o.id) === String(orderId));
    if (!ord) return;

    const subtotal = Number(ord.subtotal || ord.finalTotal || 0);
    const discountInput = document.getElementById('quick-accept-discount-input');
    const discount = discountInput ? Math.max(0, Number(discountInput.value) || 0) : Number(ord.discount || 0);
    const isTakeaway = (ord.orderType === 'takeaway');
    const delCharge = isTakeaway ? 0 : (Number(document.getElementById('quick-del-charge-input')?.value) || 0);
    const finalTotal = Math.max(0, subtotal - discount + delCharge);

    // Update the top action card total
    const grandTotalEl = document.getElementById('quick-grand-total-val');
    if (grandTotalEl) grandTotalEl.textContent = `₹${finalTotal}`;

    // Also update the bottom summary breakdown
    const summaryDelFeeEl = document.getElementById('quick-summary-del-fee');
    if (summaryDelFeeEl) {
        summaryDelFeeEl.textContent = isTakeaway ? '₹0 (Takeaway)' : (delCharge > 0 ? `+₹${delCharge}` : '₹0 (Free)');
        summaryDelFeeEl.style.color = delCharge > 0 ? 'var(--brand-orange)' : '#22c55e';
    }
    const mainTotalEl = document.getElementById('quick-order-grand-total');
    if (mainTotalEl) mainTotalEl.textContent = `₹${finalTotal}`;
    const summaryDiscountRow = document.getElementById('quick-summary-discount-row');
    const summaryDiscountEl = document.getElementById('quick-summary-discount');
    if (summaryDiscountRow && summaryDiscountEl) {
        summaryDiscountRow.style.display = discount > 0 ? 'flex' : 'none';
        summaryDiscountEl.textContent = `-₹${discount}`;
    }
    const hasPaymentHistory = Array.isArray(ord.paymentTransactions) && ord.paymentTransactions.length > 0;
    const paid = Math.max(0, Number(ord.amountPaid || 0) || (!hasPaymentHistory && ord.paymentCollectedByStore ? finalTotal : 0));
    const due = Math.max(0, finalTotal - paid);
    const refunded = Math.max(0, Number(ord.amountRefunded || 0));
    const paidEl = document.getElementById('quick-summary-paid');
    const dueEl = document.getElementById('quick-summary-due');
    if (paidEl) paidEl.textContent = refunded > 0 ? `₹${paid} (₹${refunded} refunded)` : `₹${paid}`;
    if (dueEl) dueEl.textContent = (ord.status || '').toLowerCase() === 'cancelled'
        ? 'Cancelled'
        : (paid > finalTotal ? `₹0 (₹${paid - finalTotal} credit)` : `₹${due}`);
};

window.recordQuickOrderPayment = async function() {
    const orderId = window.currentQuickOrderId;
    const order = (window.cachedOrders || []).find(item => String(item._id) === String(orderId));
    const amount = Number(document.getElementById('quick-payment-amount')?.value);
    const method = document.getElementById('quick-payment-method')?.value || 'cash';
    const note = document.getElementById('quick-payment-note')?.value?.trim() || '';
    if (!order || !Number.isFinite(amount) || amount === 0 || (amount < 0 && !note)) {
        window.showAdminToast('Enter a non-zero amount; corrections also need a reason', 'warning');
        return;
    }

    const authPin = sessionStorage.getItem('adminPin') || localStorage.getItem('adminPin') || '1234';
    try {
        const response = await fetch(`${API_URL}/orders/${order._id}/payments`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-admin-pin': authPin, 'x-pin': authPin },
            body: JSON.stringify({ amount, method, note })
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || 'Could not record payment');
        Object.assign(order, result);
        if (document.getElementById('quick-payment-amount')) document.getElementById('quick-payment-amount').value = '';
        if (document.getElementById('quick-payment-note')) document.getElementById('quick-payment-note').value = '';
        const toastMessage = amount < 0 ? 'Payment correction recorded' : (result.overpaidAmount > 0 ? `Payment saved; ₹${result.overpaidAmount} is above the bill and needs review` : 'Payment recorded');
        window.showAdminToast(toastMessage, result.overpaidAmount > 0 ? 'warning' : 'success');
        window.openOrderQuickModal(order._id);
        window.fetchAndRenderOrders();
    } catch (error) {
        window.showAdminToast(error.message || 'Could not record payment', 'error');
    }
};

window.saveQuickOrderDiscount = async function() {
    const orderId = window.currentQuickOrderId;
    const order = (window.cachedOrders || []).find(item => String(item._id) === String(orderId));
    const discount = Number(document.getElementById('quick-discount-input')?.value);
    const reason = document.getElementById('quick-discount-reason')?.value?.trim() || '';
    if (!order || !Number.isFinite(discount) || discount < 0) {
        window.showAdminToast('Enter a valid discount amount', 'warning');
        return;
    }

    const authPin = sessionStorage.getItem('adminPin') || localStorage.getItem('adminPin') || '1234';
    try {
        const result = await window.persistOrderDiscount(order, discount, reason, authPin);
        Object.assign(order, result);
        window.showAdminToast('Discount saved and bill total recalculated', 'success');
        window.openOrderQuickModal(order._id);
        window.fetchAndRenderOrders();
    } catch (error) {
        window.showAdminToast(error.message || 'Could not apply discount', 'error');
    }
};

window.persistOrderDiscount = async function(order, discount, reason, authPin) {
    const response = await fetch(`${API_URL}/orders/${order._id}/discount`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-pin': authPin, 'x-pin': authPin },
        body: JSON.stringify({ discount, reason })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'Could not apply discount');
    return result;
};

window.recordQuickOrderRefund = async function() {
    const orderId = window.currentQuickOrderId;
    const order = (window.cachedOrders || []).find(item => String(item._id) === String(orderId));
    const amount = Number(document.getElementById('quick-refund-amount')?.value);
    const reason = document.getElementById('quick-refund-reason')?.value?.trim() || '';
    if (!order || !Number.isFinite(amount) || amount <= 0 || !reason) {
        window.showAdminToast('Enter a refund amount and reason', 'warning');
        return;
    }

    const authPin = sessionStorage.getItem('adminPin') || localStorage.getItem('adminPin') || '1234';
    try {
        const response = await fetch(`${API_URL}/orders/${order._id}/refunds`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-admin-pin': authPin, 'x-pin': authPin },
            body: JSON.stringify({ amount, reason })
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || 'Could not record refund');
        Object.assign(order, result);
        if (document.getElementById('quick-refund-amount')) document.getElementById('quick-refund-amount').value = '';
        if (document.getElementById('quick-refund-reason')) document.getElementById('quick-refund-reason').value = '';
        window.showAdminToast('Refund recorded', 'success');
        window.openOrderQuickModal(order._id);
        window.fetchAndRenderOrders();
    } catch (error) {
        window.showAdminToast(error.message || 'Could not record refund', 'error');
    }
};

window.handleOrderTypeToggleClick = async function(targetType) {
    const orderId = window.currentQuickOrderId;
    if (!orderId) return;

    const orders = window.cachedOrders || [];
    const ord = orders.find(o => String(o._id) === String(orderId)) || orders.find(o => String(o.id) === String(orderId));
    if (!ord) return;

    const currentStatus = (ord.status || 'pending').toLowerCase();
    if (currentStatus === 'dispatched' || currentStatus === 'delivered' || currentStatus === 'cancelled') {
        window.showAdminToast('⚠️ Order is already out for delivery or completed. Cannot switch order type.', 'warning');
        return;
    }

    if (ord.orderType === targetType) return; // Already current type

    const authPin = sessionStorage.getItem('adminPin') || localStorage.getItem('adminPin') || '1234';
    const isNowTakeaway = (targetType === 'takeaway');
    const subtotal = Number(ord.subtotal || ord.finalTotal || 0);
    const discount = Number(ord.discount || 0);
    
    let newDelCharge = 0;
    if (!isNowTakeaway) {
        // Restore default delivery fee or previous value
        newDelCharge = Number(window.cachedStoreSettings && window.cachedStoreSettings[0]?.defaultDeliveryFee) || 30;
    }
    const newFinalTotal = Math.max(0, subtotal - discount + newDelCharge);
    const existingRawAddr = (ord.customerAddress || ord.deliveryAddress || ord.address || '').trim();
    const hasRealAddr = existingRawAddr && !existingRawAddr.toLowerCase().includes('takeaway') && !existingRawAddr.toLowerCase().includes('pickup');
    if (!isNowTakeaway && !hasRealAddr) {
        window.showAdminToast('Delivery address is required before switching to delivery.', 'warning');
        return;
    }
    const newAddress = isNowTakeaway ? 'Takeaway / Self-Pickup' : existingRawAddr;

    // Update in memory first
    ord.orderType = targetType;
    ord.deliveryCharge = newDelCharge;
    ord.finalTotal = newFinalTotal;
    ord.total = newFinalTotal;
    ord.deliveryAddress = newAddress;
    ord.customerAddress = newAddress;

    try {
        const res = await fetch(`${API_URL}/orders/${ord._id}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'x-admin-pin': authPin,
                'x-pin': authPin
            },
            body: JSON.stringify({
                orderType: targetType,
                deliveryCharge: newDelCharge,
                finalTotal: newFinalTotal,
                customerAddress: newAddress
            })
        });

        if (res.ok) {
            window.showAdminToast(isNowTakeaway ? '🛍️ Switched to Takeaway! Sending updated bill.' : '🛵 Switched to Delivery! Sending updated bill.', 'success');
            window.sendOrderBillUpdateWhatsApp(ord, isNowTakeaway ? 'Switched to Self Pickup' : `Delivery Charge: ₹${newDelCharge}`);
            // Re-render modal to instantly reflect changes
            window.openOrderQuickModal(ord._id);
            // Re-render orders table
            const currentSearch = document.getElementById('global-search-input')?.value?.trim() || window.currentSearchQuery || '';
            if (typeof renderOrdersTable === 'function') renderOrdersTable(currentSearch);
        } else {
            window.showAdminToast('Failed to switch order type. Check Admin PIN.', 'error');
        }
    } catch(e) {
        window.showAdminToast('Error updating order type', 'error');
    }
};

window.editQuickOrderAddress = async function() {
    const orderId = window.currentQuickOrderId;
    if (!orderId) return;

    const orders = window.cachedOrders || [];
    const ord = orders.find(o => String(o._id) === String(orderId)) || orders.find(o => String(o.id) === String(orderId));
    if (!ord) return;

    const currentAddr = ord.customerAddress || ord.deliveryAddress || ord.address || '';
    const newAddr = prompt('✏️ Enter Customer Delivery Address & Landmark:', currentAddr);
    if (newAddr === null) return; // User cancelled
    const cleanAddr = newAddr.trim();
    if (!cleanAddr) return;

    ord.customerAddress = cleanAddr;
    ord.deliveryAddress = cleanAddr;

    const authPin = sessionStorage.getItem('adminPin') || localStorage.getItem('adminPin') || '1234';
    try {
        const res = await fetch(`${API_URL}/orders/${ord._id}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'x-admin-pin': authPin,
                'x-pin': authPin
            },
            body: JSON.stringify({ customerAddress: cleanAddr })
        });

        if (res.ok) {
            window.showAdminToast('✅ Delivery Address updated successfully!', 'success');
            const addrEl = document.getElementById('quick-cust-address');
            if (addrEl) addrEl.textContent = cleanAddr;
        } else {
            window.showAdminToast('Failed to update address', 'error');
        }
    } catch(e) {
        window.showAdminToast('Error saving address', 'error');
    }
};

window.confirmQuickOrder = async function(orderId) {
    const orders = window.cachedOrders || [];
    const order = orders.find(o => String(o._id) === String(orderId)) || orders.find(o => String(o.id) === String(orderId));
    if (!order || !order._id) return;

    const isTakeaway = (order.orderType === 'takeaway');
    const authPin = sessionStorage.getItem('adminPin') || localStorage.getItem('adminPin') || '1234';
    const delCharge = isTakeaway ? 0 : (Number(document.getElementById('quick-del-charge-input')?.value) || 0);
    const subtotal = Number(order.subtotal || order.finalTotal || 0);
    const discount = Number(document.getElementById('quick-accept-discount-input')?.value ?? order.discount ?? 0);
    const discountReason = document.getElementById('quick-accept-discount-reason')?.value?.trim() || '';
    if (!Number.isFinite(discount) || discount < 0 || discount > subtotal) {
        window.showAdminToast('Discount must be between ₹0 and the food subtotal', 'warning');
        return;
    }
    const estTime = window.readEstimatedTimeRange('quick-est-time-min', 'quick-est-time-max');
    if (!estTime) return;

    let discountApplied = false;
    let paymentSaved = false;
    try {
        if (discount !== Number(order.discount || 0)) {
            if (discount > 0 && !discountReason) {
                window.showAdminToast('Add a reason for the discount', 'warning');
                return;
            }
            const discountResult = await window.persistOrderDiscount(order, discount, discountReason, authPin);
            Object.assign(order, discountResult);
            discountApplied = true;
        }
        const finalTotal = Math.max(0, subtotal - Number(order.discount || 0) + delCharge);
        const payment = window.getAcceptPaymentDetails(order, finalTotal, 'quick-accept-payment-panel');
        if (!payment) return;
        if (payment.paid > window.getStoredOrderPaymentDetails(order).paid) {
            const paymentResult = await window.recordAcceptOrderPayment(order, payment, authPin, 'quick-accept-payment-panel');
            Object.assign(order, paymentResult, { paymentCollectedByStore: true });
            paymentSaved = true;
        }
        const res = await fetch(`${API_URL}/orders/${order._id}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'x-admin-pin': authPin,
                'x-pin': authPin
            },
            body: JSON.stringify({
                status: 'accepted',
                deliveryCharge: delCharge,
                finalTotal: finalTotal,
                estimatedTime: estTime
            })
        });

        if (res.ok) {
            Object.assign(order, {
                status: 'accepted',
                deliveryCharge: delCharge,
                finalTotal: finalTotal,
                total: finalTotal,
                estimatedTime: estTime
            });
            window.showAdminToast(`✅ Order #${String(order._id).slice(-6).toUpperCase()} Confirmed!`, 'success');
            closeModal('order-quick-modal');
            window.fetchAndRenderOrders();

            // Open WhatsApp Confirmation note to customer
            const targetPhone = order.whatsappPhone || order.customerPhone || '';
            const rawPhone = String(targetPhone).replace(/\D/g, '').slice(-10);
            const shortId = String(order._id).slice(-6).toUpperCase();
            const itemsList = (order.items || []).map(it => window.formatAdminWaOrderItem(it)).join('\n') || '• Order Items';

            const baseUrl = typeof window.getFrontendBaseUrl === 'function' ? window.getFrontendBaseUrl() : ((window.cachedStoreSettings && window.cachedStoreSettings[0]?.canonicalUrl) ? window.cachedStoreSettings[0].canonicalUrl.replace(/\/+$/, '') : 'https://littiwale.co.in');
            const trackingLink = `${baseUrl}/track.html?id=${order._id}`;

            const orderTypeHeader = isTakeaway ? '*🛍️ TAKEAWAY ORDER CONFIRMED — LITTIWALE BARBIL*' : '*✅ ORDER CONFIRMED — LITTIWALE BARBIL*';
            const locationInfo = isTakeaway 
                ? `*📍 Pickup Location:* ${window.CLOUD_KITCHEN_PICKUP_ADDRESS}\n*🗺️ Google Maps Directions:* ${window.CLOUD_KITCHEN_MAP_URL}\n*⏱️ Ready for Pickup in:* ${estTime}` 
                : `*📍 Delivery Address:* ${order.customerAddress || order.deliveryAddress || order.address || 'ADDRESS NOT PROVIDED - CALL CUSTOMER BEFORE DISPATCH'}\n*⏱️ Estimated Delivery:* ${estTime}`;

            const paymentDetails = window.getStoredOrderPaymentDetails({ ...order, finalTotal, total: finalTotal });
            const paymentNote = paymentDetails.status === 'paid'
                ? `Paid ₹${paymentDetails.paid} ✅`
                : paymentDetails.paid > 0
                    ? `₹${paymentDetails.paid} received, ₹${paymentDetails.due} due`
                    : `₹${paymentDetails.due} due (${order.paymentMethod || 'COD'})`;

            const msg = `${orderTypeHeader}\n\n` +
                        `Hi *${order.customerName || 'Customer'}*,\n` +
                        `Thank you! Your order *#${shortId}* has been accepted and is now cooking fresh in our kitchen! 👨‍🍳🔥\n\n` +
                        `${locationInfo}\n\n` +
                        `*📋 Order Items:*\n${itemsList}\n\n` +
                        `*💰 Bill Breakdown:*\n` +
                        `• Food Items Subtotal: ₹${subtotal}\n` +
                        (discount > 0 ? `• Discount: -₹${discount}\n` : '') +
                        (isTakeaway ? `• Delivery Charge: ₹0 (Self Pickup)\n` : `• Delivery Charge: ₹${delCharge}\n`) +
                        `*👉 Grand Total: ₹${finalTotal} (${paymentNote})*\n\n` +
                        `*🔴 Live Order Tracking & Bill:* ${trackingLink}\n\n` +
                        (isTakeaway ? `We look forward to serving you at our counter. See you shortly! ❤️\n*— Team Littiwale Barbil*` : `We will notify you the moment your food is out for delivery! ❤️\n*— Team Littiwale Barbil*`);

            if (rawPhone) {
                window.openWhatsAppMessage(`91${rawPhone}`, msg);
            }
        } else {
            const errorPayload = await res.json().catch(() => ({}));
            const savedMessage = paymentSaved ? 'Payment saved, but order confirmation failed: ' : discountApplied ? 'Discount saved, but order confirmation failed: ' : '';
            window.showAdminToast(`${savedMessage}${errorPayload.error || 'Failed to confirm order. Please check PIN.'}`, 'error');
        }
    } catch(e) {
        const savedMessage = paymentSaved ? 'Payment saved, but order confirmation failed: ' : discountApplied ? 'Discount saved, but order confirmation failed: ' : '';
        window.showAdminToast(`${savedMessage}${e.message || 'Error confirming order'}`, 'error');
    }
};

// Start Continuous Background Polling every 3 seconds for zero-refresh live updates
if (!window.adminOrdersLivePollInterval) {
    window.adminOrdersLivePollInterval = setInterval(() => {
        window.fetchAndRenderOrders();
        if (typeof loadStoreSettings === 'function') loadStoreSettings();
    }, 3000);
}

// Initial fetch on script execution
window.fetchAndRenderOrders();

window.ordersCurrentPage = 1;
window.ordersPerPage = 10;
window.ordersStatusFilter = 'all';
window.ordersSearchQuery = '';

window.handleOrdersSearch = function(q) {
    window.ordersSearchQuery = (q || '').trim();
    window.ordersCurrentPage = 1;
    renderOrdersTable();
};

window.setOrdersStatusFilter = function(status, btnEl) {
    window.ordersStatusFilter = status || 'all';
    window.ordersCurrentPage = 1;
    document.querySelectorAll('.order-filter-pill').forEach(b => b.classList.remove('active'));
    if (btnEl) btnEl.classList.add('active');
    renderOrdersTable();
};

window.setOrdersPage = function(page) {
    window.ordersCurrentPage = page;
    renderOrdersTable();
    const sec = document.getElementById('orders-section');
    if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
};

function renderOrdersTable(filterQuery = '') {
    const tbody = document.getElementById('live-orders-tbody');
    const mobileCardsContainer = document.getElementById('mobile-orders-cards-container');
    const paginationInfo = document.getElementById('orders-pagination-info');
    const paginationControls = document.getElementById('orders-pagination-controls');

    if (!tbody && !mobileCardsContainer) return;

    let orders = window.cachedOrders || [];

    // 1. Status Filter across all orders
    const curStatus = (window.ordersStatusFilter || 'all').toLowerCase();
    if (curStatus !== 'all') {
        orders = orders.filter(ord => {
            const s = (ord.status || 'pending').toLowerCase();
            if (curStatus === 'pending') return s === 'pending';
            if (curStatus === 'accepted') return s === 'accepted' || s === 'confirmed' || s === 'cooking' || s === 'preparing';
            if (curStatus === 'dispatched') return s === 'dispatched';
            if (curStatus === 'delivered') return s === 'delivered';
            if (curStatus === 'cancelled') return s === 'cancelled';
            return s === curStatus;
        });
    }

    // 2. Universal Search Across ALL Orders (Not Just Page-wise)
    const activeInput = document.getElementById('orders-table-search-input') || document.getElementById('global-search-input');
    const rawQ = (filterQuery !== '' ? filterQuery : (window.ordersSearchQuery || (activeInput ? activeInput.value : ''))).trim();

    if (rawQ) {
        const q = rawQ.toLowerCase();
        const qClean = q.replace(/^#/, '');
        const qPhone = q.replace(/\D/g, '');

        orders = orders.filter(ord => {
            const shortId = ord._id ? String(ord._id).slice(-6).toLowerCase() : '';
            const fullId = ord._id ? String(ord._id).toLowerCase() : '';
            const name = (ord.customerName || '').toLowerCase();
            const phone = (ord.customerPhone || ord.whatsappPhone || '').replace(/\D/g, '');
            const items = (ord.items || []).map(i => i.name || '').join(' ').toLowerCase();

            const matchId = shortId.includes(qClean) || fullId.includes(qClean);
            const matchName = name.includes(q);
            const matchPhone = qPhone.length >= 3 && phone.includes(qPhone);
            const matchItems = items.includes(q);

            return matchId || matchName || matchPhone || matchItems;
        });
    }

    const totalMatching = orders.length;
    const pageSize = window.ordersPerPage || 10;
    const totalPages = Math.ceil(totalMatching / pageSize) || 1;

    if (window.ordersCurrentPage > totalPages) window.ordersCurrentPage = totalPages;
    if (window.ordersCurrentPage < 1) window.ordersCurrentPage = 1;

    const startIdx = (window.ordersCurrentPage - 1) * pageSize;
    const paginatedOrders = orders.slice(startIdx, startIdx + pageSize);

    // Empty State
    if (totalMatching === 0) {
        const emptyHtml = `
            <div style="text-align:center; padding:40px 20px; color:var(--text-muted);">
                <div style="font-size:36px; margin-bottom:10px;">${rawQ ? '🔍' : '🛍️'}</div>
                <div style="font-size:15px; font-weight:700; color:#fff; margin-bottom:4px;">${rawQ ? `No Orders Matching "${rawQ}"` : 'No Orders Found'}</div>
                <div style="font-size:12px; color:var(--text-dim); max-width:380px; margin:0 auto;">
                    ${rawQ ? 'Try searching with a different order ID, customer name, or phone number.' : 'Orders placed from the website or WhatsApp will appear here.'}
                </div>
            </div>
        `;
        if (tbody) {
            tbody.innerHTML = `<tr><td colspan="7" style="padding:0;">${emptyHtml}</td></tr>`;
        }
        if (mobileCardsContainer) {
            mobileCardsContainer.innerHTML = emptyHtml;
        }
        if (paginationInfo) paginationInfo.textContent = 'Showing 0 orders';
        if (paginationControls) paginationControls.innerHTML = '';
        return;
    }

    // A. Render Desktop Table (10 Orders on Current Page)
    if (tbody) {
        tbody.innerHTML = paginatedOrders.map(ord => {
            const orderId = ord._id ? String(ord._id).slice(-6).toUpperCase() : 'LW-ORD';
            const itemsStr = (ord.items || []).map(it => `${it.quantity}x ${it.name}`).join(', ') || 'Custom items';
            const total = ord.finalTotal || ord.subtotal || 0;
            const delCharge = Number(ord.deliveryCharge || 0);
            const status = (ord.status || 'pending').toLowerCase();
            const statusBadge = status === 'delivered' ? 'badge-open' : (status === 'cancelled' ? 'badge-closed' : (status === 'accepted' || status === 'confirmed' ? 'badge-active' : (status === 'dispatched' ? 'badge-info' : 'badge-new')));
            const formattedDate = ord.createdAt ? new Date(ord.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
            const isTakeaway = (ord.orderType === 'takeaway');

            return `
                <tr onclick="window.openOrderQuickModal('${ord._id}')" style="cursor:pointer;" title="Tap to view full order details & actions">
                    <td style="font-family:monospace; font-weight:900; color:var(--brand-orange);" onclick="event.stopPropagation(); window.openOrderQuickModal('${ord._id}')">
                        #${orderId}
                    </td>
                    <td onclick="event.stopPropagation(); window.openOrderQuickModal('${ord._id}')">
                        <div style="font-weight:700; color:#fff;">${ord.customerName || 'Customer'}</div>
                        <div style="font-size:11px; color:var(--text-dim);">${formattedDate} • <span style="text-transform:capitalize; color:var(--brand-gold);">${ord.orderType || 'delivery'}</span></div>
                    </td>
                    <td onclick="event.stopPropagation();"><a href="tel:${ord.customerPhone}" style="color:var(--text-muted); text-decoration:none; font-weight:600;">${ord.customerPhone || 'N/A'}</a></td>
                    <td style="max-width:220px; font-size:12.5px;" title="${itemsStr}">${itemsStr}</td>
                    <td>
                        <div style="font-weight:900; color:var(--brand-gold);">₹${total}</div>
                        <div style="font-size:10.5px; color:var(--text-dim);">${isTakeaway ? 'Takeaway' : 'Del: ₹' + delCharge}</div>
                    </td>
                    <td><span class="badge ${statusBadge}">${window.getAdminOrderStatusLabel(ord)}</span></td>
                    <td onclick="event.stopPropagation();">
                        <div style="display:flex; gap:6px; align-items:center;">
                            <button type="button" class="btn btn-sm btn-primary" style="padding:6px 12px; font-size:11.5px; font-weight:800; background:var(--brand-orange); color:#000;" onclick="window.openOrderQuickModal('${ord._id}')" title="Open Order Details">
                                <span>👁️ Manage</span>
                            </button>
                            <button type="button" class="btn btn-sm" style="padding:6px 8px; font-size:11px; background:rgba(234,88,12,0.18); border:1px solid rgba(234,88,12,0.4); color:#ea580c; font-weight:800;" onclick="window.printThermalReceipt('${ord._id}')" title="Print Bluetooth Thermal Bill (58mm/80mm)">
                                🖨️ Thermal
                            </button>
                            <button type="button" class="btn btn-sm btn-secondary" style="padding:6px 8px; font-size:11px;" onclick="window.openA4InvoiceModal('${ord._id}')" title="View & Print Official Bill (A4 PDF)">
                                📄
                            </button>
                            <button type="button" class="btn btn-sm btn-secondary" style="padding:6px 8px; font-size:11px; background:rgba(37,211,102,0.12); border-color:rgba(37,211,102,0.3); color:#4ade80;" onclick="window.openWhatsAppQuickModal('${ord._id}')" title="WhatsApp Customer">
                                💬
                            </button>
                            <button type="button" class="btn btn-sm btn-outline" style="padding:6px 8px; font-size:11px; border-color:rgba(239,68,68,0.35); color:#f87171;" onclick="window.confirmDeleteOrder('${ord._id}', '#${orderId}')" title="Delete Order">
                                🗑️
                            </button>
                        </div>
                    </td>
                </tr>
            `;
        }).join('');
    }

    // B. Render Mobile Cards (Card System, 10 on Current Page)
    if (mobileCardsContainer) {
        mobileCardsContainer.innerHTML = paginatedOrders.map(ord => {
            const orderId = ord._id ? String(ord._id).slice(-6).toUpperCase() : 'LW-ORD';
            const itemsStr = (ord.items || []).map(it => `${it.quantity}x ${it.name}`).join(', ') || 'Custom items';
            const total = ord.finalTotal || ord.subtotal || 0;
            const delCharge = Number(ord.deliveryCharge || 0);
            const status = (ord.status || 'pending').toLowerCase();
            const statusBadge = status === 'delivered' ? 'badge-open' : (status === 'cancelled' ? 'badge-closed' : (status === 'accepted' || status === 'confirmed' ? 'badge-active' : (status === 'dispatched' ? 'badge-info' : 'badge-new')));
            const formattedDate = ord.createdAt ? new Date(ord.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
            const targetPhone = ord.whatsappPhone || ord.customerPhone || '';
            const rawPhone = targetPhone.replace(/\D/g, '').slice(-10);
            const isTakeaway = (ord.orderType === 'takeaway');

            return `
                <div class="mobile-order-card" onclick="window.openOrderQuickModal('${ord._id}')">
                    <!-- Top Row: Order ID + Time + Status Pill -->
                    <div class="mobile-order-card-header">
                        <div>
                            <span class="mobile-order-id">#${orderId}</span>
                            <span style="font-size:11px; color:var(--text-dim); margin-left:6px;">${formattedDate}</span>
                        </div>
                        <span class="badge ${statusBadge}">${window.getAdminOrderStatusLabel(ord)}</span>
                    </div>

                    <!-- Middle Meta: Customer Info & Call / WA shortcuts -->
                    <div class="mobile-order-card-meta">
                        <div>
                            <div class="mobile-order-cust-name">${ord.customerName || 'Customer'}</div>
                            <div class="mobile-order-cust-type">
                                <span style="color:var(--brand-gold); font-weight:700;">${isTakeaway ? '🛍️ Takeaway' : '🛵 Home Delivery'}</span>
                                ${rawPhone ? `• +91 ${rawPhone}` : ''}
                            </div>
                        </div>
                        <div class="mobile-order-phone-actions" onclick="event.stopPropagation();">
                            ${rawPhone ? `
                                <a href="tel:${rawPhone}" class="mobile-phone-btn call" title="Call Customer">📞</a>
                                <a href="javascript:void(0)" onclick="window.openWhatsAppQuickModal('${ord._id}')" class="mobile-phone-btn wa" title="WhatsApp Customer">💬</a>
                            ` : ''}
                        </div>
                    </div>

                    <!-- Items Summary Box -->
                    <div class="mobile-order-items-box">
                        <div style="font-weight:700; color:#fff; margin-bottom:2px;">🛒 Items:</div>
                        <div>${itemsStr}</div>
                    </div>

                    <!-- Footer: Total Amount + Actions -->
                    <div class="mobile-order-card-footer" onclick="event.stopPropagation();">
                        <div class="mobile-order-total-block">
                            <span class="mobile-order-total-amount">₹${total}</span>
                            <span class="mobile-order-total-type">${isTakeaway ? 'Takeaway' : 'Delivery: ₹' + delCharge}</span>
                        </div>
                        <div class="mobile-order-actions-group">
                            <button type="button" class="btn btn-sm btn-primary" style="padding:7px 14px; font-size:12px; font-weight:800; background:var(--brand-orange); color:#000;" onclick="window.openOrderQuickModal('${ord._id}')">
                                👁️ Manage
                            </button>
                            <button type="button" class="btn btn-sm" style="padding:7px 11px; font-size:12px; font-weight:800; background:rgba(234,88,12,0.18); border:1px solid rgba(234,88,12,0.4); color:#ea580c;" onclick="window.printThermalReceipt('${ord._id}')" title="Print Bluetooth Thermal Bill">
                                🖨️
                            </button>
                            <button type="button" class="btn btn-sm btn-secondary" style="padding:7px 9px; font-size:12px;" onclick="window.openA4InvoiceModal('${ord._id}')" title="Print Bill">
                                📄
                            </button>
                            <button type="button" class="btn btn-sm btn-outline" style="padding:7px 9px; font-size:12px; border-color:rgba(239,68,68,0.35); color:#f87171;" onclick="window.confirmDeleteOrder('${ord._id}', '#${orderId}')" title="Delete">
                                🗑️
                            </button>
                        </div>
                    </div>
                </div>
            `;
        }).join('');
    }

    // C. Render Pagination Bar
    if (paginationInfo) {
        const endIdx = Math.min(startIdx + pageSize, totalMatching);
        paginationInfo.textContent = `Showing ${startIdx + 1}–${endIdx} of ${totalMatching} orders (Page ${window.ordersCurrentPage} of ${totalPages})`;
    }

    if (paginationControls) {
        let controlsHtml = '';
        if (totalPages > 1) {
            controlsHtml += `
                <button type="button" class="page-nav-btn" onclick="window.setOrdersPage(${window.ordersCurrentPage - 1})" ${window.ordersCurrentPage === 1 ? 'disabled' : ''}>
                    ◀ Prev
                </button>
            `;

            // Max 5 page numbers around current
            let startP = Math.max(1, window.ordersCurrentPage - 2);
            let endP = Math.min(totalPages, startP + 4);
            if (endP - startP < 4) startP = Math.max(1, endP - 4);

            for (let p = startP; p <= endP; p++) {
                controlsHtml += `
                    <button type="button" class="page-number-pill ${p === window.ordersCurrentPage ? 'active' : ''}" onclick="window.setOrdersPage(${p})">
                        ${p}
                    </button>
                `;
            }

            controlsHtml += `
                <button type="button" class="page-nav-btn" onclick="window.setOrdersPage(${window.ordersCurrentPage + 1})" ${window.ordersCurrentPage >= totalPages ? 'disabled' : ''}>
                    Next ▶
                </button>
            `;
        }
        paginationControls.innerHTML = controlsHtml;
    }
}

window.directUpdateOrderStatus = async function(orderId, newStatus) {
    const authPin = sessionStorage.getItem('adminPin') || localStorage.getItem('adminPin') || '1234';
    try {
        const res = await fetch(`${API_URL}/orders/${orderId}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'x-admin-pin': authPin,
                'x-pin': authPin
            },
            body: JSON.stringify({ status: newStatus })
        });
        if (res.ok) {
            window.showAdminToast(`Order status updated to: ${newStatus.toUpperCase()}`, 'success');
            window.fetchAndRenderOrders();
            return true;
        } else {
            window.showAdminToast('Failed to update order status', 'error');
            return false;
        }
    } catch(e) {
        window.showAdminToast('Error updating status', 'error');
        return false;
    }
};

window.markOrderCompletedDirect = async function(orderId) {
    const updated = await window.directUpdateOrderStatus(orderId, 'delivered');
    if (updated && typeof window.sendCustomerDeliveredWhatsApp === 'function') {
        window.sendCustomerDeliveredWhatsApp(orderId);
    }
};

window.currentRevenueTimeframe = 'daily';
window.customRevenueFromDate = null;
window.customRevenueToDate = null;

window.setRevenueTimeframe = function(timeframe) {
    window.currentRevenueTimeframe = timeframe;

    // Update active tab buttons styling
    const tabs = ['daily', 'weekly', 'monthly', 'yearly', 'all', 'custom'];
    tabs.forEach(t => {
        const btn = document.getElementById(`rev-tab-${t}`);
        if (btn) {
            if (t === timeframe) {
                btn.style.background = 'var(--brand-orange)';
                btn.style.color = '#fff';
                btn.style.fontWeight = '800';
            } else {
                btn.style.background = 'transparent';
                btn.style.color = '#cbd5e1';
                btn.style.fontWeight = '700';
            }
        }
    });

    const customDateWrap = document.getElementById('rev-custom-date-container');
    if (customDateWrap) {
        customDateWrap.style.display = (timeframe === 'custom') ? 'flex' : 'none';
    }

    if (timeframe !== 'custom') {
        renderWebsiteRevenue();
    }
};

window.applyCustomRevenueFilter = function() {
    const fromInput = document.getElementById('rev-custom-from-date');
    const toInput = document.getElementById('rev-custom-to-date');
    const fromVal = fromInput ? fromInput.value : '';
    const toVal = toInput ? toInput.value : '';

    if (!fromVal || !toVal) {
        window.showAdminToast('Please select both From and To dates', 'warning');
        return;
    }

    window.customRevenueFromDate = new Date(fromVal);
    window.customRevenueFromDate.setHours(0, 0, 0, 0);

    window.customRevenueToDate = new Date(toVal);
    window.customRevenueToDate.setHours(23, 59, 59, 999);

    if (window.customRevenueFromDate > window.customRevenueToDate) {
        window.showAdminToast('From Date cannot be after To Date', 'error');
        return;
    }

    const badge = document.getElementById('rev-custom-range-badge');
    if (badge) {
        badge.textContent = `(${new Date(fromVal).toLocaleDateString([], { month: 'short', day: 'numeric' })} — ${new Date(toVal).toLocaleDateString([], { month: 'short', day: 'numeric' })})`;
    }

    renderWebsiteRevenue();
};

window.loadFinanceData = function() {
    renderWebsiteRevenue();
};

function getFinanceFilteredOrders(timeframe = window.currentRevenueTimeframe || 'daily') {
    const allOrders = window.cachedOrders || [];
    const now = new Date();
    let activePeriodLabel = 'Today';
    let filteredOrders = allOrders;

    if (timeframe === 'daily') {
        const todayStr = now.toDateString();
        filteredOrders = allOrders.filter(o => o.createdAt && new Date(o.createdAt).toDateString() === todayStr);
        activePeriodLabel = `Today (${now.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })})`;
    } else if (timeframe === 'weekly') {
        const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        filteredOrders = allOrders.filter(o => o.createdAt && new Date(o.createdAt) >= sevenDaysAgo);
        activePeriodLabel = `Last 7 Days (${sevenDaysAgo.toLocaleDateString([], { month: 'short', day: 'numeric' })} — ${now.toLocaleDateString([], { month: 'short', day: 'numeric' })})`;
    } else if (timeframe === 'monthly') {
        const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        filteredOrders = allOrders.filter(o => o.createdAt && new Date(o.createdAt) >= thirtyDaysAgo);
        activePeriodLabel = `This Month (${now.toLocaleDateString([], { month: 'long', year: 'numeric' })})`;
    } else if (timeframe === 'yearly') {
        const currentYear = now.getFullYear();
        filteredOrders = allOrders.filter(o => o.createdAt && new Date(o.createdAt).getFullYear() === currentYear);
        activePeriodLabel = `Year ${currentYear} (All Months)`;
    } else if (timeframe === 'all') {
        filteredOrders = allOrders;
        activePeriodLabel = 'All Time (Lifetime Orders)';
    } else if (timeframe === 'custom' && window.customRevenueFromDate && window.customRevenueToDate) {
        filteredOrders = allOrders.filter(o => {
            if (!o.createdAt) return false;
            const oDate = new Date(o.createdAt);
            return oDate >= window.customRevenueFromDate && oDate <= window.customRevenueToDate;
        });
        activePeriodLabel = `Custom: ${window.customRevenueFromDate.toLocaleDateString([], { month: 'short', day: 'numeric' })} — ${window.customRevenueToDate.toLocaleDateString([], { month: 'short', day: 'numeric' })}`;
    }

    const deliveredOrders = filteredOrders.filter(o => String(o.status || '').toLowerCase() === 'delivered');
    return { activePeriodLabel, filteredOrders, deliveredOrders };
}

function parseFinanceDeliveryBoy(raw) {
    if (!raw) return { id: '', name: '', phone: '', earning: null };
    if (typeof raw === 'object') return raw;
    try { return JSON.parse(raw) || {}; } catch (_) { return {}; }
}

function computeOrderFinanceMetrics(ord) {
    const itemSubtotal = Number(ord.subtotal || 0);
    const discount = Number(ord.discount || 0);
    const netItemTotal = Math.max(0, itemSubtotal - discount);
    const fallbackFood = ord.finalTotal ? Math.max(0, Number(ord.finalTotal) - Number(ord.deliveryCharge || 0)) : 0;
    const foodAmount = netItemTotal > 0 ? netItemTotal : fallbackFood;
    const delFee = Number(ord.deliveryCharge || 0);
    const grandTotal = Number(ord.finalTotal || (foodAmount + delFee));
    const recordedPaid = Number(ord.amountPaid || 0);
    const paid = recordedPaid > 0 ? recordedPaid : (ord.paymentCollectedByStore ? grandTotal : 0);
    const due = Math.max(0, grandTotal - paid);

    const status = String(ord.status || 'pending').toLowerCase();
    const isDeliveryOrder = String(ord.orderType || 'delivery').toLowerCase() === 'delivery';
    const rider = parseFinanceDeliveryBoy(ord.deliveryBoy);
    const riderPayout = (status === 'delivered' && isDeliveryOrder)
        ? Math.max(0, Number(rider.earning !== undefined && rider.earning !== null ? rider.earning : delFee))
        : 0;
    const foodCollected = status === 'delivered'
        ? Math.max(0, Math.min(foodAmount, paid - (paid >= delFee ? delFee : 0)))
        : Math.max(0, Math.min(foodAmount, paid));

    const txs = Array.isArray(ord.paymentTransactions) ? ord.paymentTransactions : [];
    const latestMethod = txs.length ? (txs[txs.length - 1].method || ord.paymentMethod || 'cod') : (ord.paymentMethod || 'cod');
    return {
        foodAmount,
        discount,
        delFee,
        grandTotal,
        paid,
        due,
        foodCollected,
        riderPayout,
        riderName: String(rider.name || '').trim() || (isDeliveryOrder ? 'Self / Unassigned' : 'Self Pickup'),
        riderPhone: String(rider.phone || '').trim(),
        isDeliveryOrder,
        status,
        paymentMethodLabel: String(latestMethod).toUpperCase()
    };
}

window.openFinanceBreakdownModal = function(metricKey = 'food_revenue') {
    const isDashboardScope = metricKey === 'dashboard_revenue';
    const timeframe = isDashboardScope ? 'all' : (window.currentRevenueTimeframe || 'daily');
    const { activePeriodLabel, filteredOrders, deliveredOrders } = getFinanceFilteredOrders(timeframe);

    const METRIC_META = {
        dashboard_revenue: { title: '💰 Total Revenue Breakdown (All Delivered Orders)', empty: 'No delivered orders recorded yet.' },
        food_revenue: { title: '💰 Food Revenue (Net) — Order Breakdown', empty: 'No delivered orders in this timeframe.' },
        delivered_orders: { title: '🛍️ Delivered Orders Breakdown', empty: 'No delivered orders in this timeframe.' },
        food_aov: { title: '📊 Food Average Order Value (AOV) Breakdown', empty: 'No delivered orders to compute AOV in this timeframe.' },
        billed_sales: { title: '🧾 Billed Sales & Delivery Fees Breakdown', empty: 'No billed delivered orders in this timeframe.' },
        payments_received: { title: '✓ Payments Received — Store Food Revenue Collections', empty: 'No completed food collections in this timeframe.' },
        delivery_boys: { title: '🛵 Paid to Delivery Boys — Rider Payout Register', empty: 'No delivered orders with delivery boy fees in this timeframe.' },
        outstanding_due: { title: '! Outstanding Due — Pending Before Delivery / Pickup', empty: 'Zero pending bills — every active and delivered order is settled!' }
    };
    const meta = METRIC_META[metricKey] || METRIC_META.food_revenue;

    let matchingOrders = deliveredOrders;
    if (metricKey === 'payments_received') {
        matchingOrders = deliveredOrders.filter(o => computeOrderFinanceMetrics(o).foodCollected > 0);
    } else if (metricKey === 'delivery_boys') {
        matchingOrders = deliveredOrders.filter(o => {
            const m = computeOrderFinanceMetrics(o);
            return m.isDeliveryOrder && m.riderPayout > 0;
        });
    } else if (metricKey === 'outstanding_due') {
        matchingOrders = filteredOrders.filter(o => {
            const m = computeOrderFinanceMetrics(o);
            return m.status !== 'cancelled' && m.due > 0;
        });
    }

    let sumFood = 0, sumDel = 0, sumGrand = 0, sumPaidCustomer = 0, sumFoodCollected = 0, sumRiderPayout = 0, sumDue = 0;
    const riderSummaryMap = new Map();
    matchingOrders.forEach(o => {
        const m = computeOrderFinanceMetrics(o);
        sumFood += m.foodAmount;
        sumDel += m.delFee;
        sumGrand += m.grandTotal;
        sumPaidCustomer += m.paid;
        sumFoodCollected += m.foodCollected;
        sumRiderPayout += m.riderPayout;
        sumDue += m.due;

        if (metricKey === 'delivery_boys') {
            const rKey = `${m.riderName}__${m.riderPhone}`;
            const cur = riderSummaryMap.get(rKey) || { name: m.riderName, phone: m.riderPhone, trips: 0, payout: 0 };
            cur.trips += 1;
            cur.payout += m.riderPayout;
            riderSummaryMap.set(rKey, cur);
        }
    });
    const avgFood = matchingOrders.length ? Math.round(sumFood / matchingOrders.length) : 0;

    const titleEl = document.getElementById('fin-breakdown-title');
    const subEl = document.getElementById('fin-breakdown-subtitle');
    const sumEl = document.getElementById('fin-breakdown-summary');
    const bodyEl = document.getElementById('fin-breakdown-body');
    if (!titleEl || !bodyEl) return;

    titleEl.textContent = meta.title;
    subEl.textContent = `${activePeriodLabel} • ${matchingOrders.length} matching order${matchingOrders.length === 1 ? '' : 's'} (click any row to inspect full order)`;

    if (metricKey === 'delivery_boys') {
        sumEl.innerHTML = `
            <div class="fin-bk-stat"><div class="fin-bk-stat-label">Delivery Orders</div><div class="fin-bk-stat-val">${matchingOrders.length}</div></div>
            <div class="fin-bk-stat"><div class="fin-bk-stat-label">Active Riders</div><div class="fin-bk-stat-val" style="color:var(--brand-gold);">${riderSummaryMap.size}</div></div>
            <div class="fin-bk-stat"><div class="fin-bk-stat-label">Paid to Delivery Boys</div><div class="fin-bk-stat-val" style="color:#fb923c;">₹${sumRiderPayout.toLocaleString('en-IN')}</div></div>
            <div class="fin-bk-stat"><div class="fin-bk-stat-label">Order Billed Value</div><div class="fin-bk-stat-val">₹${sumGrand.toLocaleString('en-IN')}</div></div>
        `;
    } else if (metricKey === 'payments_received') {
        sumEl.innerHTML = `
            <div class="fin-bk-stat"><div class="fin-bk-stat-label">Delivered Orders</div><div class="fin-bk-stat-val">${matchingOrders.length}</div></div>
            <div class="fin-bk-stat"><div class="fin-bk-stat-label">Customer Collected (Gross)</div><div class="fin-bk-stat-val">₹${sumPaidCustomer.toLocaleString('en-IN')}</div></div>
            <div class="fin-bk-stat"><div class="fin-bk-stat-label">Paid to Delivery Boys</div><div class="fin-bk-stat-val" style="color:#fb923c;">− ₹${sumDel.toLocaleString('en-IN')}</div></div>
            <div class="fin-bk-stat"><div class="fin-bk-stat-label">Store Net Food Received</div><div class="fin-bk-stat-val" style="color:#34d399;">₹${sumFoodCollected.toLocaleString('en-IN')}</div></div>
        `;
    } else {
        sumEl.innerHTML = `
            <div class="fin-bk-stat"><div class="fin-bk-stat-label">Orders</div><div class="fin-bk-stat-val">${matchingOrders.length}</div></div>
            <div class="fin-bk-stat"><div class="fin-bk-stat-label">Food Net (Avg ₹${avgFood})</div><div class="fin-bk-stat-val" style="color:var(--brand-gold);">₹${sumFood.toLocaleString('en-IN')}</div></div>
            <div class="fin-bk-stat"><div class="fin-bk-stat-label">Delivery Fees</div><div class="fin-bk-stat-val" style="color:#fb923c;">₹${sumDel.toLocaleString('en-IN')}</div></div>
            <div class="fin-bk-stat"><div class="fin-bk-stat-label">Grand Billed</div><div class="fin-bk-stat-val">₹${sumGrand.toLocaleString('en-IN')}</div></div>
            <div class="fin-bk-stat"><div class="fin-bk-stat-label">Store Food Received</div><div class="fin-bk-stat-val" style="color:#34d399;">₹${sumFoodCollected.toLocaleString('en-IN')}</div></div>
            <div class="fin-bk-stat"><div class="fin-bk-stat-label">Pending Due</div><div class="fin-bk-stat-val" style="color:${sumDue > 0 ? '#fbbf24' : '#94a3b8'};">₹${sumDue.toLocaleString('en-IN')}</div></div>
        `;
    }

    if (matchingOrders.length === 0) {
        bodyEl.innerHTML = `
            <div style="text-align:center; padding:38px 18px; color:var(--text-muted);">
                <div style="font-size:32px; margin-bottom:8px;">${metricKey === 'outstanding_due' ? '🎉' : '🛵'}</div>
                <div style="font-size:14px; font-weight:700; color:#fff; margin-bottom:4px;">${meta.empty}</div>
                <div style="font-size:12px;">Period: ${activePeriodLabel}</div>
            </div>
        `;
    } else if (metricKey === 'delivery_boys') {
        const riderCardsHtml = [...riderSummaryMap.values()].sort((a, b) => b.payout - a.payout).map(r => `
            <div style="background:rgba(249,115,22,0.08); border:1px solid rgba(249,115,22,0.28); border-radius:10px; padding:10px 14px; display:flex; justify-content:space-between; align-items:center; gap:10px;">
                <div>
                    <div style="font-weight:800; color:#fff; font-size:13.5px;">🛵 ${window.escapeAdminOrderHtml(r.name)}</div>
                    <div style="font-size:11.5px; color:var(--text-muted);">${r.phone ? window.escapeAdminOrderHtml(r.phone) + ' • ' : ''}${r.trips} deliver${r.trips === 1 ? 'y' : 'ies'}</div>
                </div>
                <div style="font-size:16px; font-weight:900; color:#fb923c;">₹${r.payout.toLocaleString('en-IN')}</div>
            </div>
        `).join('');

        bodyEl.innerHTML = `
            <div style="padding:12px 14px; border-bottom:1px solid rgba(255,255,255,0.08);">
                <div style="font-size:11px; font-weight:800; text-transform:uppercase; color:var(--text-muted); margin-bottom:8px; letter-spacing:0.5px;">Rider-Wise Payout Summary</div>
                <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:8px;">${riderCardsHtml}</div>
            </div>
            <table class="finance-breakdown-table">
                <thead>
                    <tr>
                        <th>Order ID</th>
                        <th>Date / Time</th>
                        <th>Delivery Boy</th>
                        <th>Customer &amp; Address</th>
                        <th>Order Total</th>
                        <th>Delivery Fee Paid</th>
                    </tr>
                </thead>
                <tbody>
                    ${matchingOrders.map(ord => {
                        const orderId = ord._id ? String(ord._id).slice(-6).toUpperCase() : String(ord.orderId || 'LW-ORD');
                        const dateStr = ord.createdAt ? new Date(ord.createdAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }) : 'Today';
                        const m = computeOrderFinanceMetrics(ord);
                        const escId = String(ord._id || ord.orderId || '').replace(/'/g, "\\'");
                        return `
                            <tr onclick="window.closeModal('modal-finance-breakdown'); window.openOrderQuickModal('${escId}');" style="cursor:pointer;" title="Click to open order #${orderId}">
                                <td style="font-family:monospace; font-weight:800; color:var(--brand-orange);">#${orderId}</td>
                                <td style="font-size:11.5px; color:var(--text-dim); white-space:nowrap;">${dateStr}</td>
                                <td>
                                    <div style="font-weight:800; color:#fb923c;">${window.escapeAdminOrderHtml(m.riderName)}</div>
                                    ${m.riderPhone ? `<div style="font-size:11px; color:var(--text-muted);">${window.escapeAdminOrderHtml(m.riderPhone)}</div>` : ''}
                                </td>
                                <td>
                                    <div style="font-weight:700; color:#fff;">${window.escapeAdminOrderHtml(ord.customerName || 'Customer')}</div>
                                    <div style="font-size:11px; color:var(--text-muted); max-width:240px;">${window.escapeAdminOrderHtml(ord.customerAddress || ord.deliveryAddress || ord.address || 'Barbil')}</div>
                                </td>
                                <td style="font-weight:700; color:#fff; white-space:nowrap;">₹${m.grandTotal.toLocaleString('en-IN')}</td>
                                <td style="font-weight:900; color:#fb923c; white-space:nowrap;">₹${m.riderPayout.toLocaleString('en-IN')}</td>
                            </tr>
                        `;
                    }).join('')}
                </tbody>
            </table>
        `;
    } else {
        bodyEl.innerHTML = `
            <table class="finance-breakdown-table">
                <thead>
                    <tr>
                        <th>Order ID</th>
                        <th>Date / Time</th>
                        <th>Customer &amp; Stage</th>
                        <th>Items Ordered</th>
                        <th>Food Net</th>
                        <th>Del. Fee</th>
                        <th>Grand Total</th>
                        <th>Store Recv.</th>
                        <th>Due</th>
                        <th>Method</th>
                    </tr>
                </thead>
                <tbody>
                    ${matchingOrders.map(ord => {
                        const orderId = ord._id ? String(ord._id).slice(-6).toUpperCase() : String(ord.orderId || 'LW-ORD');
                        const dateStr = ord.createdAt ? new Date(ord.createdAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }) : 'Today';
                        const itemsStr = (ord.items || []).map(it => `${it.quantity || 1}x ${window.formatAdminOrderItemDisplay(it)}`).join(', ') || 'Custom items';
                        const m = computeOrderFinanceMetrics(ord);
                        const escId = String(ord._id || ord.orderId || '').replace(/'/g, "\\'");
                        return `
                            <tr onclick="window.closeModal('modal-finance-breakdown'); window.openOrderQuickModal('${escId}');" style="cursor:pointer;" title="Click to open order #${orderId}">
                                <td style="font-family:monospace; font-weight:800; color:var(--brand-orange);">#${orderId}</td>
                                <td style="font-size:11.5px; color:var(--text-dim); white-space:nowrap;">${dateStr}</td>
                                <td>
                                    <div style="font-weight:700; color:#fff;">${window.escapeAdminOrderHtml(ord.customerName || 'Customer')}</div>
                                    <div style="font-size:11px; color:var(--text-muted);">${ord.customerPhone || 'N/A'} • <span style="color:var(--brand-gold); text-transform:capitalize;">${ord.orderType || 'delivery'}</span> • ${window.getAdminOrderStatusLabel(ord)}</div>
                                </td>
                                <td style="max-width:220px; font-size:12px; color:#e2e8f0;">${window.escapeAdminOrderHtml(itemsStr)}</td>
                                <td style="font-weight:800; color:var(--brand-gold); white-space:nowrap;">₹${m.foodAmount.toLocaleString('en-IN')}${m.discount > 0 ? ` <span style="font-size:10px; color:#94a3b8;">(-₹${m.discount})</span>` : ''}</td>
                                <td style="color:#fb923c; white-space:nowrap;">₹${m.delFee.toLocaleString('en-IN')}</td>
                                <td style="font-weight:800; color:#fff; white-space:nowrap;">₹${m.grandTotal.toLocaleString('en-IN')}</td>
                                <td style="color:#34d399; font-weight:700; white-space:nowrap;">₹${m.foodCollected.toLocaleString('en-IN')}</td>
                                <td style="color:${m.due > 0 ? '#fbbf24' : '#94a3b8'}; font-weight:700; white-space:nowrap;">₹${m.due.toLocaleString('en-IN')}</td>
                                <td><span class="badge badge-open" style="font-size:10.5px;">${m.paymentMethodLabel}</span></td>
                            </tr>
                        `;
                    }).join('')}
                </tbody>
            </table>
        `;
    }

    window.openModal('modal-finance-breakdown');
};

function renderWebsiteRevenue() {
    const allOrders = window.cachedOrders || [];
    const timeframe = window.currentRevenueTimeframe || 'daily';
    const { activePeriodLabel, filteredOrders, deliveredOrders } = getFinanceFilteredOrders(timeframe);
    const totalDeliveredOrders = deliveredOrders.length;

    let totalFoodRevenue = 0; // Pure Food Item Net Revenue (excl. delivery fee)
    let totalDeliveryFee = 0; // Total Delivery Charges (Paid to Delivery Boys)
    let totalGrandSales = 0;  // Delivered bill value
    let totalFoodCollected = 0;
    let totalRiderPayout = 0;
    let deliveredDeliveryCount = 0;

    deliveredOrders.forEach(o => {
        const m = computeOrderFinanceMetrics(o);
        totalFoodRevenue += m.foodAmount;
        totalDeliveryFee += m.delFee;
        totalGrandSales += m.grandTotal;
        totalFoodCollected += m.foodCollected;
        totalRiderPayout += m.riderPayout;
        if (m.isDeliveryOrder && m.riderPayout > 0) deliveredDeliveryCount += 1;
    });

    // Outstanding Due stays open for active orders awaiting Delivery / Pickup (until marked delivered) + any unpaid delivered bills
    let totalOutstanding = 0;
    let pendingDueCount = 0;
    filteredOrders.forEach(o => {
        const m = computeOrderFinanceMetrics(o);
        if (m.status !== 'cancelled' && m.due > 0) {
            totalOutstanding += m.due;
            pendingDueCount += 1;
        }
    });

    const foodAov = totalDeliveredOrders > 0 ? Math.round(totalFoodRevenue / totalDeliveredOrders) : 0;

    // Update Period Labels
    const periodLabelEl = document.getElementById('rev-active-period-label');
    if (periodLabelEl) periodLabelEl.textContent = activePeriodLabel;

    const countLabelEl = document.getElementById('rev-filtered-count-label');
    if (countLabelEl) countLabelEl.textContent = `${totalDeliveredOrders} Delivered Orders (${filteredOrders.length} Total)`;

    // Update KPI Cards
    const elWebRev = document.getElementById('fin-website-revenue');
    if (elWebRev) elWebRev.textContent = `₹${totalFoodRevenue.toLocaleString('en-IN')}`;

    const elWebOrd = document.getElementById('fin-website-orders');
    if (elWebOrd) elWebOrd.textContent = `${totalDeliveredOrders}`;

    const elWebAov = document.getElementById('fin-website-aov');
    if (elWebAov) elWebAov.textContent = `₹${foodAov}`;

    const elWebGross = document.getElementById('fin-website-gross');
    if (elWebGross) elWebGross.textContent = `₹${totalGrandSales.toLocaleString('en-IN')}`;

    const elWebDelFee = document.getElementById('fin-website-del-fee');
    if (elWebDelFee) elWebDelFee.textContent = `Delivery charges: ₹${totalDeliveryFee.toLocaleString('en-IN')}`;

    const elWebCollected = document.getElementById('fin-website-collected');
    if (elWebCollected) elWebCollected.textContent = `₹${totalFoodCollected.toLocaleString('en-IN')}`;
    const elWebCollectedSub = document.getElementById('fin-website-collected-sub');
    if (elWebCollectedSub) {
        elWebCollectedSub.textContent = totalRiderPayout > 0
            ? `Net food sales (excl. ₹${totalRiderPayout.toLocaleString('en-IN')} rider fees)`
            : 'Net food revenue received';
    }

    const elWebDeliveryPaid = document.getElementById('fin-website-delivery-paid');
    if (elWebDeliveryPaid) elWebDeliveryPaid.textContent = `₹${totalRiderPayout.toLocaleString('en-IN')}`;
    const elWebDeliverySub = document.getElementById('fin-website-delivery-sub');
    if (elWebDeliverySub) {
        elWebDeliverySub.textContent = `${deliveredDeliveryCount} delivery order${deliveredDeliveryCount === 1 ? '' : 's'} completed`;
    }

    const elWebDue = document.getElementById('fin-website-due');
    if (elWebDue) elWebDue.textContent = `₹${totalOutstanding.toLocaleString('en-IN')}`;
    const elWebDueSub = document.getElementById('fin-website-due-sub');
    if (elWebDueSub) {
        elWebDueSub.textContent = pendingDueCount > 0
            ? `${pendingDueCount} order${pendingDueCount === 1 ? '' : 's'} awaiting delivery/pickup`
            : 'All active & delivered bills settled';
    }

    // Overall Dashboard Total KPI stays in sync with Total Delivered Orders
    const allDelivered = allOrders.filter(o => String(o.status || '').toLowerCase() === 'delivered');
    const elDashRev = document.getElementById('kpi-revenue');
    if (elDashRev) {
        let allFood = 0;
        allDelivered.forEach(o => { allFood += computeOrderFinanceMetrics(o).foodAmount; });
        elDashRev.textContent = `₹${allFood.toLocaleString('en-IN')}`;
    }

    const elDashOrd = document.getElementById('kpi-orders-count');
    if (elDashOrd) elDashOrd.textContent = `${allDelivered.length} total delivered`;

    // Render Detailed Finance Register Table for Filtered Orders
    const finTbody = document.getElementById('finance-tbody');
    if (finTbody) {
        if (filteredOrders.length === 0) {
            finTbody.innerHTML = `
                <tr>
                        <td colspan="10" style="text-align:center; padding:40px; color:var(--text-muted);">
                        <div style="font-size:32px; margin-bottom:8px;">🛒</div>
                        <div style="font-size:14px; font-weight:700; color:#fff; margin-bottom:4px;">No Orders in ${activePeriodLabel}</div>
                        <div style="font-size:12px; color:var(--text-dim);">No customer orders were placed in this selected timeframe. Try choosing another timeframe tab.</div>
                    </td>
                </tr>
            `;
        } else {
            finTbody.innerHTML = filteredOrders.map(ord => {
                const orderId = ord._id ? String(ord._id).slice(-6).toUpperCase() : 'LW-ORD';
                const dateStr = ord.createdAt ? new Date(ord.createdAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }) : 'Today';
                const itemsStr = (ord.items || []).map(it => `${it.quantity}x ${it.name}`).join(', ') || 'Custom items';
                const itemSubtotal = Number(ord.subtotal || 0);
                const discount = Number(ord.discount || 0);
                const netFood = Math.max(0, itemSubtotal - discount) || (ord.finalTotal ? Math.max(0, Number(ord.finalTotal) - Number(ord.deliveryCharge || 0)) : 0);
                const delFee = Number(ord.deliveryCharge || 0);
                const grandTotal = Number(ord.finalTotal || (netFood + delFee));
                const recordedPaid = Number(ord.amountPaid || 0);
                const paid = recordedPaid || (ord.paymentCollectedByStore ? grandTotal : 0);
                const due = Math.max(0, grandTotal - paid);
                const status = (ord.status || 'pending').toLowerCase();
                const statusBadge = status === 'delivered' ? 'badge-open' : (status === 'cancelled' ? 'badge-closed' : (status === 'accepted' || status === 'confirmed' ? 'badge-active' : (status === 'dispatched' ? 'badge-info' : 'badge-new')));

                return `
                    <tr onclick="window.openOrderQuickModal('${ord._id}')" style="cursor:pointer;" title="Click to view order details">
                        <td style="font-family:monospace; font-weight:800; color:var(--brand-orange);">#${orderId}</td>
                        <td style="font-size:11.5px; color:var(--text-dim);">${dateStr}</td>
                        <td>
                            <div style="font-weight:700; color:#fff;">${ord.customerName || 'Customer'}</div>
                            <div style="font-size:11px; color:var(--text-muted);">${ord.customerPhone || 'N/A'} • <span style="color:var(--brand-gold); text-transform:capitalize;">${ord.orderType || 'delivery'}</span></div>
                        </td>
                        <td style="max-width:200px; font-size:12px;" title="${itemsStr}">${itemsStr}</td>
                        <td style="font-weight:800; color:var(--brand-gold);">₹${netFood}</td>
                        <td style="color:var(--brand-orange); font-weight:600;">₹${delFee}</td>
                        <td style="font-weight:900; color:#fff;">₹${grandTotal}</td>
                        <td style="color:#34d399; font-weight:700;">₹${paid}</td>
                        <td style="color:${due > 0 ? '#fbbf24' : '#94a3b8'}; font-weight:700;">₹${due}</td>
                        <td><span class="badge ${statusBadge}">${window.getAdminOrderStatusLabel(ord)}</span></td>
                    </tr>
                `;
            }).join('');
        }
    }
}

// =======================
// ANALYTICS & MENU INTELLIGENCE
// =======================
window.renderAnalyticsData = function() {
    const dishes = window.cachedMenuItems || [];
    if (!dishes.length) return;

    const total = dishes.length;
    let totalPrice = 0;
    let vegCount = 0;
    let nonVegCount = 0;
    let cloudCount = 0;
    let outletCount = 0;

    let under100 = 0;
    let mid100_250 = 0;
    let above250 = 0;

    const catCounts = {};

    dishes.forEach(d => {
        const price = Number(d.price || 0);
        totalPrice += price;
        
        if (d.isVeg) vegCount++;
        else nonVegCount++;

        if (d.availableAt?.cloudKitchen !== false) cloudCount++;
        if (d.availableAt?.dineInOutlet !== false) outletCount++;

        if (price < 100) under100++;
        else if (price <= 250) mid100_250++;
        else above250++;

        const catName = (typeof d.category === 'object' ? d.category?.name : d.category) || 'General';
        catCounts[catName] = (catCounts[catName] || 0) + 1;
    });

    const avgPrice = total > 0 ? Math.round(totalPrice / total) : 0;
    const vegPct = total > 0 ? Math.round((vegCount / total) * 100) : 0;
    const nonVegPct = total > 0 ? Math.round((nonVegCount / total) * 100) : 0;

    const elTotal = document.getElementById('analytics-total-dishes');
    if (elTotal) elTotal.textContent = total;

    const elAvg = document.getElementById('analytics-avg-price');
    if (elAvg) elAvg.textContent = `₹${avgPrice}`;

    const elVeg = document.getElementById('analytics-veg-dishes');
    if (elVeg) elVeg.textContent = vegCount;
    const elVegPct = document.getElementById('analytics-veg-pct');
    if (elVegPct) elVegPct.textContent = `${vegPct}% of Menu`;

    const elNonVeg = document.getElementById('analytics-nonveg-dishes');
    if (elNonVeg) elNonVeg.textContent = nonVegCount;
    const elNonVegPct = document.getElementById('analytics-nonveg-pct');
    if (elNonVegPct) elNonVegPct.textContent = `${nonVegPct}% of Menu`;

    // Render Category volume bars
    const catBars = document.getElementById('analytics-categories-bars');
    if (catBars) {
        const sortedCats = Object.entries(catCounts).sort((a, b) => b[1] - a[1]).slice(0, 7);
        catBars.innerHTML = sortedCats.map(([cat, count]) => {
            const pct = Math.round((count / total) * 100);
            return `
                <div>
                    <div style="display:flex; justify-content:space-between; font-size:12.5px; margin-bottom:4px;">
                        <span style="color:#fff; font-weight:600;">${cat}</span>
                        <span style="color:var(--text-muted);">${count} items (${pct}%)</span>
                    </div>
                    <div style="height:6px; background:rgba(255,255,255,0.06); border-radius:3px; overflow:hidden;">
                        <div style="width:${pct}%; height:100%; background:var(--brand-orange); border-radius:3px;"></div>
                    </div>
                </div>
            `;
        }).join('');
    }

    // Location breakdown
    const elLoc = document.getElementById('analytics-location-breakdown');
    if (elLoc) {
        elLoc.innerHTML = `
            <div style="display:flex; justify-content:space-between; font-size:12.5px; margin-bottom:6px;">
                <span style="color:#fff;">☁️ Cloud Kitchen (Delivery)</span>
                <strong style="color:#4ade80;">${cloudCount} items</strong>
            </div>
            <div style="display:flex; justify-content:space-between; font-size:12.5px;">
                <span style="color:#fff;">🏪 Dine-in Outlet (Physical)</span>
                <strong style="color:#60a5fa;">${outletCount} items</strong>
            </div>
        `;
    }

    // Price brackets
    const elBrackets = document.getElementById('analytics-price-brackets');
    if (elBrackets) {
        elBrackets.innerHTML = `
            <div style="display:flex; justify-content:space-between; font-size:12.5px; margin-bottom:6px;">
                <span style="color:var(--text-muted);">Budget (&lt; ₹100)</span>
                <strong style="color:#fff;">${under100} dishes</strong>
            </div>
            <div style="display:flex; justify-content:space-between; font-size:12.5px; margin-bottom:6px;">
                <span style="color:var(--text-muted);">Standard (₹100 – ₹250)</span>
                <strong style="color:#fff;">${mid100_250} dishes</strong>
            </div>
            <div style="display:flex; justify-content:space-between; font-size:12.5px;">
                <span style="color:var(--text-muted);">Premium (&gt; ₹250)</span>
                <strong style="color:var(--brand-gold);">${above250} dishes</strong>
            </div>
        `;
    }
};

// =======================
// NAVIGATION & UI HELPERS
// =======================
window.navigateAdminBack = function() {
    window.switchSection('dashboard-section');
};

window.switchSection = function(targetId) {
    if (!targetId) targetId = 'dashboard-section';

    // Role guard for Order Manager: can only access dashboard, orders, and menu
    let user = {};
    try {
        user = JSON.parse(localStorage.getItem('adminUser') || sessionStorage.getItem('adminUser') || '{}');
    } catch(e) {}
    const isOrderManager = (user.role === 'order_manager' || (user.email && user.email.toLowerCase().includes('orders@')));
    if (isOrderManager && !['dashboard-section', 'orders-section', 'menu-section', 'billing-section'].includes(targetId)) {
        if (typeof window.showAdminToast === 'function') {
            window.showAdminToast('🔒 Section restricted for Orders & Kitchen Desk', 'warning');
        }
        targetId = 'dashboard-section';
    }

    // Persist current active section across page refreshes
    try {
        sessionStorage.setItem('lw_admin_active_section', targetId);
        const cleanHash = targetId.replace('-section', '');
        history.replaceState(null, null, '#' + cleanHash);
    } catch(e) {}

    // Toggle Back button visibility (Visible on all sections except home Dashboard)
    const backBtn = document.getElementById('content-back-btn') || document.getElementById('header-back-btn');
    if (backBtn) {
        if (targetId !== 'dashboard-section') {
            backBtn.style.display = 'inline-flex';
        } else {
            backBtn.style.display = 'none';
        }
    }

    const allNavs = document.querySelectorAll('.nav-item');
    const allTabs = document.querySelectorAll('.tab-section');
    
    let matchedNav = false;
    allNavs.forEach(n => {
        if (n.getAttribute('data-target') === targetId) {
            n.classList.add('active');
            matchedNav = true;
            const title = n.getAttribute('data-title') || (targetId === 'dashboard-section' ? 'Dashboard' : 'Admin Panel');
            const bc = n.getAttribute('data-bc') || title;
            const titleEl = document.getElementById('header-page-title');
            const bcEl = document.getElementById('breadcrumb-current');
            if (titleEl) titleEl.textContent = title;
            if (bcEl) bcEl.textContent = bc;
        } else {
            n.classList.remove('active');
        }
    });

    if (!matchedNav && targetId === 'dashboard-section') {
        const dashNav = document.querySelector('.nav-item[data-target="dashboard-section"]');
        if (dashNav) dashNav.classList.add('active');
        const titleEl = document.getElementById('header-page-title');
        const bcEl = document.getElementById('breadcrumb-current');
        if (titleEl) titleEl.textContent = 'Dashboard';
        if (bcEl) bcEl.textContent = 'Dashboard';
    }
    
    allTabs.forEach(s => {
        if (s.id === targetId) {
            s.classList.remove('hidden');
            s.classList.add('active');
        } else {
            s.classList.add('hidden');
            s.classList.remove('active');
        }
    });

    if (targetId === 'dashboard-section') {
        if (typeof renderDynamicDashboard === 'function') renderDynamicDashboard();
    }
    if (targetId === 'media-section') fetchReels();
    if (targetId === 'menu-section') loadMenu();
    if (targetId === 'coupons-section') loadCoupons();
    if (targetId === 'settings-section') loadStoreSettings();
    if (targetId === 'analytics-section') window.renderAnalyticsData();
    if (targetId === 'finance-section') window.loadFinanceData();
    if (targetId === 'orders-section') window.fetchAndRenderOrders();
    if (targetId === 'billing-section') {
        if (typeof window.renderBillingTab === 'function') window.renderBillingTab();
    }
    if (targetId === 'seo-section') window.loadSeoSettings();
    if (targetId === 'media-library-section') window.renderMediaLibrary();

    if (typeof window.updateContextualSearchPlaceholder === 'function') {
        window.updateContextualSearchPlaceholder(targetId);
    }

    // Scroll to top of page and main content view
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    const mainContentEl = document.querySelector('.main-content') || document.querySelector('.dashboard-main') || document.getElementById('dashboard-screen');
    if (mainContentEl) mainContentEl.scrollTop = 0;

    // Close sidebar on mobile after navigating
    if (typeof window.closeSidebarMobile === 'function') {
        window.closeSidebarMobile();
    }
};

window.toggleRestaurantGlobalStatus = async function() {
    const isCurrentlyOnline = document.getElementById('header-status-text')?.textContent.toLowerCase().includes('open');
    const newStatus = !isCurrentlyOnline;
    const payload = newStatus
        ? { isOnline: true, offlineReason: '', offlineDuration: '', offlineUntil: '' }
        : { isOnline: false, offlineReason: 'Temporarily closed by Admin' };

    try {
        await apiCall('/settings/cloud', 'PUT', payload);
        await apiCall('/settings/outlet', 'PUT', payload);

        window.showAdminToast(
            newStatus ? '🟢 Restaurant is now LIVE & Accepting Orders!' : '🔴 Restaurant is now OFFLINE / Closed!',
            newStatus ? 'success' : 'warning',
            'Store Status Changed'
        );
        loadStoreSettings();
    } catch(e) {
        window.showAdminToast('Error toggling restaurant status', 'error');
    }
};

window.switchToCmsTab = function(subTabId, scrollTarget = null) {
    try {
        sessionStorage.setItem('lw_admin_active_cms_tab', subTabId);
        history.replaceState(null, null, '#media-' + subTabId);
    } catch(e) {}

    window.switchSection('media-section');
    if (typeof window.switchCmsSubTab === 'function') {
        window.switchCmsSubTab(subTabId);
    }

    if (scrollTarget) {
        setTimeout(() => {
            let targetEl = null;
            if (scrollTarget === 'hero') targetEl = document.getElementById('cms-hero-group');
            else if (scrollTarget === 'about') targetEl = document.getElementById('cms-about-group');
            else if (scrollTarget === 'why') targetEl = document.getElementById('cms-why-group');
            
            if (targetEl) {
                targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        }, 150);
    }
};

window.toggleNavGroup = function(groupId) {
    const el = document.getElementById(groupId);
    if (el) el.classList.toggle('open');
};

window.quickToggleStoreModal = function() {
    if (typeof openScheduleModal === 'function') {
        openScheduleModal('cloud');
    }
};

window.showNotificationDrawer = function() {
    const isCloudOnline = document.getElementById('header-status-text')?.textContent.includes('Open');
    const menuCount = (window.cachedMenuItems || []).length;
    window.showAdminToast(`Operational Status: ${isCloudOnline ? '🟢 Cloud Kitchen is LIVE (11 AM - 10 PM)' : '🔴 Store is Offline'} • ${menuCount} dishes active`, 'info', 'System Notifications');
};

window.refreshOrders = function() {
    if (typeof window.fetchAndRenderOrders === 'function') window.fetchAndRenderOrders();
    window.showAdminToast('Orders refreshed and up to date!', 'success');
};

window.openAnnouncementModal = function() {
    window.switchToCmsTab('announcements-tab');
    document.getElementById('cms-announcements-grid')?.scrollIntoView({ behavior: 'smooth' });
};

// ==========================================
// CONTEXTUAL LIVE SEARCH CONTROLLER
// ==========================================
window.currentSearchQuery = '';

window.handleContextualSearch = function(e) {
    const query = (e.target.value || '').trim();
    window.currentSearchQuery = query;
    const clearBtn = document.getElementById('clear-search-btn');
    if (clearBtn) clearBtn.style.display = query ? 'inline-block' : 'none';

    const activeTab = document.querySelector('.tab-section.active')?.id || 'dashboard-section';

    if (activeTab === 'orders-section') {
        window.ordersSearchQuery = query;
        window.ordersCurrentPage = 1;
        renderOrdersTable(query);
    } else if (activeTab === 'menu-section') {
        renderMenuGrid(query);
    } else if (activeTab === 'coupons-section' && typeof renderCoupons === 'function') {
        renderCoupons(query);
    } else if (activeTab === 'announcements-section' && typeof renderAnnouncements === 'function') {
        renderAnnouncements(query);
    } else {
        renderDashboardSearchDropdown(query.toLowerCase());
    }
};

window.clearContextualSearch = function() {
    const input = document.getElementById('global-search-input');
    if (input) {
        input.value = '';
        input.dispatchEvent(new Event('input'));
    }
    const clearBtn = document.getElementById('clear-search-btn');
    if (clearBtn) clearBtn.style.display = 'none';
};

window.updateContextualSearchPlaceholder = function(targetId) {
    const input = document.getElementById('global-search-input');
    if (!input) return;
    
    // Clear search on tab switch so user has clean context
    input.value = '';
    window.currentSearchQuery = '';
    const clearBtn = document.getElementById('clear-search-btn');
    if (clearBtn) clearBtn.style.display = 'none';
    const dropdown = document.getElementById('global-search-results');
    if (dropdown) dropdown.style.display = 'none';

    if (targetId === 'orders-section') {
        input.placeholder = 'Search orders by ID (#LW...), Customer Name, Phone...';
    } else if (targetId === 'menu-section') {
        input.placeholder = 'Search menu by Dish Name, Category, Veg/Non-Veg...';
    } else if (targetId === 'coupons-section') {
        input.placeholder = 'Search coupons by promo code...';
    } else if (targetId === 'media-section' || targetId === 'announcements-section') {
        input.placeholder = 'Search banners, announcements, deals...';
    } else if (targetId === 'settings-section') {
        input.placeholder = 'Search store timings & delivery settings...';
    } else {
        input.placeholder = 'Search dishes, categories, sections...';
    }
};

window.renderDashboardSearchDropdown = function(query) {
    const dropdown = document.getElementById('global-search-results');
    if (!dropdown) return;

    if (!query) {
        dropdown.style.display = 'none';
        dropdown.innerHTML = '';
        return;
    }

    const results = [];

    // 1. Search Sections
    const sections = [
        { name: 'Dashboard Overview', icon: '📊', sectionId: 'dashboard-section' },
        { name: 'Menu Catalog (151 Dishes)', icon: '🍱', sectionId: 'menu-section' },
        { name: 'Live Orders Management', icon: '🛍️', sectionId: 'orders-section' },
        { name: 'Finance & Online Revenue', icon: '💰', sectionId: 'finance-section' },
        { name: 'Analytics & Reports', icon: '📈', sectionId: 'analytics-section' },
        { name: 'Store Opening Hours & Delivery', icon: '⏰', sectionId: 'settings-section' },
        { name: 'Discount Coupons & Promos', icon: '🏷️', sectionId: 'coupons-section' },
        { name: 'Media Library Gallery', icon: '🖼️', sectionId: 'media-library-section' },
        { name: 'Website Hero Section CMS', icon: '✨', sectionId: 'media-section', tab: 'hero-tab' },
        { name: 'About Us Story CMS', icon: 'ℹ️', sectionId: 'media-section', tab: 'about-tab' },
        { name: 'Social Reels & Instagram CMS', icon: '📱', sectionId: 'media-section', tab: 'reels-tab' },
        { name: 'Craziest Deals CMS', icon: '🔥', sectionId: 'media-section', tab: 'deals-tab' },
        { name: 'Announcements Banner CMS', icon: '📢', sectionId: 'media-section', tab: 'announcements-tab' }
    ];

    sections.forEach(s => {
        if (s.name.toLowerCase().includes(query)) {
            results.push({
                type: 'Section',
                title: s.name,
                subtitle: 'Navigation Jump',
                icon: s.icon,
                onClick: `window.switchSection('${s.sectionId}'); ${s.tab ? `window.switchToCmsTab('${s.tab}');` : ''} document.getElementById('global-search-results').style.display='none';`
            });
        }
    });

    // 2. Search Dishes (Strict Name & Category matching)
    (window.cachedMenuItems || []).forEach(dish => {
        const dishName = (dish.name || '').toLowerCase();
        const category = (dish.category || '').toLowerCase();
        if (dishName.includes(query) || category.includes(query)) {
            results.push({
                type: 'Dish',
                title: dish.name,
                subtitle: `₹${dish.price} • ${dish.category || 'General'}`,
                icon: '🍲',
                onClick: `window.switchSection('menu-section'); if(typeof editMenu==='function') editMenu('${dish._id}'); document.getElementById('global-search-results').style.display='none';`
            });
        }
    });

    // 3. Search Orders (Strict ID, Customer Name & Phone matching)
    const qClean = query.replace(/^#/, '').toLowerCase();
    const qPhone = query.replace(/\D/g, '');

    (window.cachedOrders || []).forEach(ord => {
        const id = String(ord._id || '');
        const shortId = id.slice(-6).toLowerCase();
        const fullId = id.toLowerCase();
        const name = (ord.customerName || '').toLowerCase();
        const phone = (ord.customerPhone || ord.whatsappPhone || '').replace(/\D/g, '');

        const matchId = shortId.includes(qClean) || fullId.includes(qClean);
        const matchName = name.includes(query);
        const matchPhone = qPhone.length >= 3 && phone.includes(qPhone);

        if (matchId || matchName || matchPhone) {
            results.push({
                type: 'Order',
                title: `Order #${id.slice(-6).toUpperCase()} - ${ord.customerName || 'Customer'}`,
                subtitle: `₹${ord.finalTotal || ord.subtotal || 0} • ${ord.status || 'pending'}`,
                icon: '🛍️',
                onClick: `window.switchSection('orders-section'); if(typeof openOrderConfirmModal==='function') openOrderConfirmModal('${ord._id}'); document.getElementById('global-search-results').style.display='none';`
            });
        }
    });

    if (results.length === 0) {
        dropdown.innerHTML = `<div style="padding:14px 16px; font-size:12.5px; color:var(--text-dim); text-align:center;">No matching results for "${query}"</div>`;
        dropdown.style.display = 'block';
        return;
    }

    dropdown.innerHTML = results.slice(0, 8).map(r => `
        <div class="search-result-item" onclick="${r.onClick}" style="display:flex; align-items:center; gap:12px; padding:10px 14px; cursor:pointer; border-bottom:1px solid rgba(255,255,255,0.05); transition:background 0.2s;">
            <span style="font-size:18px;">${r.icon}</span>
            <div style="flex:1;">
                <div style="font-size:13px; font-weight:700; color:#fff;">${r.title}</div>
                <div style="font-size:11px; color:var(--text-dim);">${r.type} • ${r.subtitle}</div>
            </div>
        </div>
    `).join('');
    dropdown.style.display = 'block';
};

window.handleHeaderStoreToggle = async function(e) {
    const toggleInput = document.getElementById('header-store-switch');
    if (!toggleInput) return;
    const isNowChecked = toggleInput.checked;

    if (!isNowChecked) {
        // User wants to turn store OFFLINE -> Revert switch momentarily until offline reason/duration is submitted
        toggleInput.checked = true;
        openOfflineStatusModal();
    } else {
        // User wants to turn store ONLINE -> Go online instantly!
        confirmGoOnline();
    }
};

function updateLiveHeaderDate() {
    const d = new Date();
    const options = { day: 'numeric', month: 'short', year: 'numeric' };
    const el = document.getElementById('live-date-text');
    if (el) el.textContent = d.toLocaleDateString('en-GB', options);
}

// Nav Click Listeners
document.querySelectorAll('.nav-item').forEach(item => {
    item.addEventListener('click', () => {
        const targetId = item.getAttribute('data-target');
        if (targetId) window.switchSection(targetId);
    });
});

// Sidebar Collapsing & Mobile Toggles
window.closeSidebarMobile = function() {
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('sidebar-overlay');
    if (sidebar) sidebar.classList.remove('open');
    if (overlay) overlay.classList.remove('active');
    document.body.style.overflow = '';
};

window.toggleSidebarMobile = function() {
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('sidebar-overlay');
    if (!sidebar) return;
    
    if (window.innerWidth <= 900) {
        const isOpen = sidebar.classList.toggle('open');
        if (overlay) overlay.classList.toggle('active', isOpen);
        document.body.style.overflow = isOpen ? 'hidden' : '';
    } else {
        sidebar.classList.toggle('collapsed');
    }
};

document.getElementById('sidebar-toggle-btn')?.addEventListener('click', window.toggleSidebarMobile);
document.getElementById('mobile-menu-btn')?.addEventListener('click', window.toggleSidebarMobile);
document.getElementById('sidebar-close-btn')?.addEventListener('click', window.closeSidebarMobile);

// Close sidebar on navigation
document.querySelectorAll('.nav-item').forEach(item => {
    item.addEventListener('click', () => {
        if (window.innerWidth <= 900) {
            window.closeSidebarMobile();
        }
    });
});

// Close sidebar on Escape key
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        window.closeSidebarMobile();
    }
});

updateLiveHeaderDate();


// =======================
// DATA FETCHING
// =======================
async function apiCall(endpoint, method = 'GET', body = null) {
    const headers = {
        'Content-Type': 'application/json'
    };
    if (authPin) headers['x-admin-pin'] = authPin;
    if (authToken) headers['Authorization'] = `Bearer ${authToken}`;

    const options = {
        method,
        headers,
        cache: 'no-store'
    };
    if (body) options.body = JSON.stringify(body);
    
    const res = await fetch(`${API_URL}${endpoint}`, options);
    if (res.status === 401) {
        if (logoutBtn) logoutBtn.click();
        throw new Error('Unauthorized');
    }
    // Handle empty responses
    const text = await res.text();
    if (!text) return {};
    try {
        return JSON.parse(text);
    } catch(e) {
        return {};
    }
}

function ensureUploadProgressWidget() {
    if (!document.getElementById('lw-upload-progress-styles')) {
        const style = document.createElement('style');
        style.id = 'lw-upload-progress-styles';
        style.textContent = `
            #lw-admin-upload-progress {
                position: fixed;
                bottom: 24px;
                right: 24px;
                width: min(360px, calc(100vw - 32px));
                background: #141720;
                border: 1.5px solid rgba(249, 115, 22, 0.55);
                border-radius: 14px;
                padding: 14px 16px;
                box-shadow: 0 18px 40px rgba(0, 0, 0, 0.65);
                z-index: 999999;
                display: none;
                color: #f8fafc;
                font-family: inherit;
            }
            @media (max-width: 600px) {
                #lw-admin-upload-progress {
                    right: 50%;
                    transform: translateX(50%);
                    bottom: 18px;
                }
            }
            .lw-up-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 10px;
                margin-bottom: 10px;
                font-size: 13px;
                font-weight: 700;
            }
            .lw-up-pct {
                color: #fb923c;
                font-variant-numeric: tabular-nums;
                font-weight: 800;
            }
            .lw-up-track {
                width: 100%;
                height: 8px;
                border-radius: 999px;
                background: rgba(255, 255, 255, 0.08);
                overflow: hidden;
            }
            .lw-up-fill {
                height: 100%;
                width: 0%;
                border-radius: 999px;
                background: linear-gradient(90deg, #f97316, #fbbf24);
                transition: width 0.18s ease, background 0.2s ease;
            }
        `;
        document.head.appendChild(style);
    }

    let box = document.getElementById('lw-admin-upload-progress');
    if (!box) {
        box = document.createElement('div');
        box.id = 'lw-admin-upload-progress';
        box.innerHTML = `
            <div class="lw-up-header">
                <span id="lw-up-label">Uploading...</span>
                <span id="lw-up-pct" class="lw-up-pct">0%</span>
            </div>
            <div class="lw-up-track">
                <div id="lw-up-fill" class="lw-up-fill"></div>
            </div>
        `;
        document.body.appendChild(box);
    }
    return box;
}

let lwUploadHideTimer = null;
window.showUploadProgress = function(percent, label = 'Uploading...', isError = false) {
    if (lwUploadHideTimer) {
        clearTimeout(lwUploadHideTimer);
        lwUploadHideTimer = null;
    }
    const box = ensureUploadProgressWidget();
    const clamped = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
    const labelEl = document.getElementById('lw-up-label');
    const pctEl = document.getElementById('lw-up-pct');
    const fillEl = document.getElementById('lw-up-fill');

    box.style.display = 'block';
    box.style.borderColor = isError ? 'rgba(239, 68, 68, 0.7)' : (clamped >= 100 ? 'rgba(34, 197, 94, 0.7)' : 'rgba(249, 115, 22, 0.55)');
    if (labelEl) labelEl.textContent = label;
    if (pctEl) {
        pctEl.textContent = isError ? 'Failed' : `${clamped}%`;
        pctEl.style.color = isError ? '#f87171' : (clamped >= 100 ? '#4ade80' : '#fb923c');
    }
    if (fillEl) {
        fillEl.style.width = `${clamped}%`;
        fillEl.style.background = isError
            ? '#ef4444'
            : (clamped >= 100 ? 'linear-gradient(90deg, #22c55e, #4ade80)' : 'linear-gradient(90deg, #f97316, #fbbf24)');
    }
};

window.hideUploadProgress = function(delayMs = 800) {
    if (lwUploadHideTimer) clearTimeout(lwUploadHideTimer);
    lwUploadHideTimer = setTimeout(() => {
        const box = document.getElementById('lw-admin-upload-progress');
        if (box) box.style.display = 'none';
    }, delayMs);
};

async function apiCallWithProgress(endpoint, method = 'POST', body = null, options = {}) {
    const label = options.label || 'Saving changes...';
    const buttonEl = options.buttonEl || null;
    const origBtnHtml = buttonEl ? buttonEl.innerHTML : null;
    const origBtnDisabled = buttonEl ? buttonEl.disabled : false;

    const setStep = (pct, msg) => {
        window.showUploadProgress(pct, msg);
        if (buttonEl) {
            buttonEl.disabled = true;
            buttonEl.textContent = `${msg} (${Math.round(pct)}%)`;
        }
    };

    setStep(8, label);

    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open(method, `${API_URL}${endpoint}`, true);
        xhr.setRequestHeader('Content-Type', 'application/json');
        const activePin = (typeof authPin !== 'undefined' && authPin) ? authPin : (sessionStorage.getItem('adminPin') || localStorage.getItem('adminPin') || '');
        const activeToken = (typeof authToken !== 'undefined' && authToken) ? authToken : (sessionStorage.getItem('adminToken') || localStorage.getItem('adminToken') || '');
        if (activePin) {
            xhr.setRequestHeader('x-admin-pin', activePin);
            xhr.setRequestHeader('x-pin', activePin);
        }
        if (activeToken) {
            xhr.setRequestHeader('Authorization', `Bearer ${activeToken}`);
        }

        if (xhr.upload) {
            xhr.upload.onprogress = (e) => {
                if (e.lengthComputable && e.total > 0) {
                    const pct = Math.min(88, Math.max(10, Math.round((e.loaded / e.total) * 88)));
                    setStep(pct, pct < 85 ? label : 'Processing on server...');
                }
            };
            xhr.upload.onload = () => {
                setStep(92, 'Saving to database...');
            };
        }

        xhr.onload = () => {
            if (buttonEl) {
                buttonEl.disabled = origBtnDisabled;
                buttonEl.innerHTML = origBtnHtml;
            }
            if (xhr.status === 401) {
                window.showUploadProgress(100, 'Unauthorized', true);
                window.hideUploadProgress(1600);
                if (typeof logoutBtn !== 'undefined' && logoutBtn) logoutBtn.click();
                return reject(new Error('Unauthorized'));
            }
            let parsed = {};
            try {
                parsed = xhr.responseText ? JSON.parse(xhr.responseText) : {};
            } catch (e) {}

            if (xhr.status >= 200 && xhr.status < 300) {
                window.showUploadProgress(100, 'Completed!');
                window.hideUploadProgress(900);
                resolve(parsed);
            } else {
                const errMsg = parsed.error || parsed.message || `Request failed (${xhr.status})`;
                window.showUploadProgress(100, errMsg, true);
                window.hideUploadProgress(1800);
                reject(new Error(errMsg));
            }
        };

        xhr.onerror = () => {
            if (buttonEl) {
                buttonEl.disabled = origBtnDisabled;
                buttonEl.innerHTML = origBtnHtml;
            }
            window.showUploadProgress(100, 'Network error during upload', true);
            window.hideUploadProgress(1800);
            reject(new Error('Network error during upload'));
        };

        xhr.send(body ? JSON.stringify(body) : null);
    });
}

window.cachedAnnouncements = [];
window.cachedCustomerReviews = [];
window.cachedCoupons = [];

window.getFrontendBaseUrl = function() {
    return (window.frontendUrl || (window.cachedStoreSettings && window.cachedStoreSettings[0]?.canonicalUrl) || 'https://littiwale.co.in').replace(/\/+$/, '');
};

async function loadAppConfig() {
    try {
        const res = await fetch(`${API_URL}/config`);
        const config = await res.json();
        if (config && config.frontendUrl) {
            window.frontendUrl = config.frontendUrl;
            const linkEl = document.getElementById('live-website-link');
            if (linkEl) linkEl.href = config.frontendUrl;
        }
    } catch(e) {}
}

async function fetchData() {
    // 1. Instant 0ms render from cache immediately
    if (typeof renderDynamicDashboard === 'function') {
        renderDynamicDashboard();
    }

    // 2. Parallel Fast Async Fetching across all endpoints
    await Promise.allSettled([
        loadAppConfig(),
        loadCategories(),
        loadMenu(),
        loadAnnouncements(),
        loadCustomerReviews(),
        loadCoupons(),
        loadStoreSettings(),
        (typeof window.fetchAndRenderOrders === 'function') ? window.fetchAndRenderOrders() : Promise.resolve(),
        (typeof window.loadFinanceData === 'function') ? window.loadFinanceData() : Promise.resolve(),
        (typeof loadHeroCmsSettings === 'function') ? loadHeroCmsSettings() : Promise.resolve(),
        (typeof fetchReels === 'function') ? fetchReels() : Promise.resolve()
    ]);

    // 3. Final fresh render
    if (typeof renderDynamicDashboard === 'function') {
        renderDynamicDashboard();
    }
}

window.renderDynamicDashboard = function() {
    const menus = window.cachedMenuItems || [];
    const categories = window.cachedCategories || [];
    const announcements = window.cachedAnnouncements || [];
    const coupons = window.cachedCoupons || [];
    const settings = (window.cachedStoreSettings && window.cachedStoreSettings[0]) ? window.cachedStoreSettings[0] : null;

    // 1. KPI Cards
    const totalMenu = menus.length;
    const totalCat = categories.length;
    const totalBanners = announcements.length;
    const totalCoupons = coupons.length;

    const elMenuKpi = document.getElementById('kpi-menu-count');
    if (elMenuKpi) elMenuKpi.textContent = (totalMenu === 0 && !window.isMenuFetchDone) ? 'Syncing...' : totalMenu;

    const elSideCount = document.getElementById('sidebar-menu-count');
    if (elSideCount) elSideCount.textContent = (totalMenu === 0 && !window.isMenuFetchDone) ? '...' : totalMenu;

    const elCatKpi = document.getElementById('kpi-categories-count');
    if (elCatKpi) elCatKpi.textContent = totalCat;

    const elCatSub = document.getElementById('kpi-categories-sub');
    if (elCatSub) elCatSub.textContent = `${totalCat} Active Sections`;

    const elBannersKpi = document.getElementById('kpi-banners-count');
    if (elBannersKpi) elBannersKpi.textContent = totalBanners;

    const elCouponsKpi = document.getElementById('kpi-coupons-count');
    if (elCouponsKpi) elCouponsKpi.textContent = totalCoupons;

    // Live Revenue calculation (connected to orders database - DELIVERED orders only)
    const orders = window.cachedOrders || [];
    const deliveredOrders = orders.filter(o => o.status === 'delivered');
    let totalFoodRevenue = 0;
    deliveredOrders.forEach(o => {
        const itemSubtotal = Number(o.subtotal || 0);
        const discount = Number(o.discount || 0);
        const netItemTotal = Math.max(0, itemSubtotal - discount);
        const fallbackFood = o.finalTotal ? Math.max(0, Number(o.finalTotal) - Number(o.deliveryCharge || 0)) : 0;
        const foodAmount = netItemTotal > 0 ? netItemTotal : fallbackFood;
        totalFoodRevenue += foodAmount;
    });

    const elRevenue = document.getElementById('kpi-revenue');
    if (elRevenue) elRevenue.textContent = `₹${totalFoodRevenue.toLocaleString('en-IN')}`;
    
    const elOrdersCount = document.getElementById('kpi-orders-count');
    if (elOrdersCount) elOrdersCount.textContent = `${deliveredOrders.length} delivered orders`;

    // 2. Modules Status
    const elModMenu = document.getElementById('module-menu-stat');
    if (elModMenu) elModMenu.textContent = `${totalMenu} Items • ${totalCat} Categories`;

    const elModBanners = document.getElementById('module-banners-stat');
    if (elModBanners) elModBanners.textContent = `${totalBanners} Live Banners`;

    const elModDeals = document.getElementById('module-deals-stat');
    const dealsCount = menus.filter(m => m.isCraziestDeal || (m.category && m.category.toLowerCase().includes('craziest deal'))).length;
    if (elModDeals) elModDeals.textContent = `${dealsCount} Hourly Combos`;

    const elModHero = document.getElementById('module-hero-stat');
    if (elModHero && settings && settings.heroTitle) {
        elModHero.textContent = `Live: "${settings.heroTitle.slice(0, 18)}..."`;
    }

    const elModAbout = document.getElementById('module-about-stat');
    if (elModAbout && settings && settings.aboutHeading) {
        elModAbout.textContent = `Live: "${settings.aboutHeading.slice(0, 18)}..."`;
    }

    const elModReels = document.getElementById('module-reels-stat');
    if (elModReels) {
        const rCount = (window.adminReelsList && window.adminReelsList.length) ? window.adminReelsList.length : 6;
        elModReels.textContent = `${rCount} Customer Reels`;
    }

    // 3. Catalog Donut Chart & Legend
    const vegCount = menus.filter(m => m.dietaryPreference === 'veg' || !m.dietaryPreference).length;
    const nonVegCount = menus.filter(m => m.dietaryPreference === 'non-veg').length;
    const vegPercent = totalMenu > 0 ? Math.round((vegCount / totalMenu) * 100) : 0;
    const nonVegPercent = totalMenu > 0 ? (100 - vegPercent) : 0;

    const donutTotal = document.getElementById('donut-total-dishes');
    if (donutTotal) donutTotal.textContent = totalMenu;

    const donutVegSlice = document.getElementById('donut-veg-slice');
    if (donutVegSlice) donutVegSlice.setAttribute('stroke-dasharray', `${vegPercent}, 100`);

    const donutNonvegSlice = document.getElementById('donut-nonveg-slice');
    if (donutNonvegSlice) {
        donutNonvegSlice.setAttribute('stroke-dasharray', `${nonVegPercent}, 100`);
        donutNonvegSlice.setAttribute('stroke-dashoffset', `-${vegPercent}`);
    }

    const donutVegCountEl = document.getElementById('donut-veg-count');
    if (donutVegCountEl) donutVegCountEl.textContent = `${vegCount} (${vegPercent}%)`;

    const donutNonvegCountEl = document.getElementById('donut-nonveg-count');
    if (donutNonvegCountEl) donutNonvegCountEl.textContent = `${nonVegCount} (${nonVegPercent}%)`;

    const donutDealsCountEl = document.getElementById('donut-deals-count');
    if (donutDealsCountEl) donutDealsCountEl.textContent = `${dealsCount} Combos`;

    const donutCatCountEl = document.getElementById('donut-categories-count');
    if (donutCatCountEl) donutCatCountEl.textContent = `${totalCat} Categories`;

    // 4. Most Ordered Bestselling Dishes (Calculated from Real Orders DB)
    const popularContainer = document.getElementById('dashboard-popular-items');
    if (popularContainer) {
        // Aggregate quantities sold per dish from cached orders
        const itemSalesMap = {};
        (window.cachedOrders || []).forEach(ord => {
            (ord.items || []).forEach(it => {
                const name = (it.name || '').trim();
                if (!name) return;
                const qty = Number(it.quantity || 1);
                const price = Number(it.price || (it.subtotal ? it.subtotal / qty : 0));
                if (!itemSalesMap[name]) {
                    itemSalesMap[name] = {
                        name: name,
                        qtySold: 0,
                        totalRevenue: 0,
                        price: price,
                        category: '',
                        image: '',
                        dietaryPreference: 'veg'
                    };
                }
                itemSalesMap[name].qtySold += qty;
                itemSalesMap[name].totalRevenue += (Number(it.subtotal) || (price * qty));
            });
        });

        // Enrich with catalog metadata
        menus.forEach(m => {
            const mName = (m.name || '').trim();
            if (itemSalesMap[mName]) {
                itemSalesMap[mName].image = m.image || '';
                itemSalesMap[mName].category = m.category || '';
                itemSalesMap[mName].dietaryPreference = m.dietaryPreference || 'veg';
                itemSalesMap[mName]._id = m._id;
                if (!itemSalesMap[mName].price) itemSalesMap[mName].price = m.price;
            }
        });

        const sortedSales = Object.values(itemSalesMap).sort((a, b) => b.qtySold - a.qtySold || b.totalRevenue - a.totalRevenue);

        let displayItems = [];
        let isRealSales = false;

        if (sortedSales.length > 0) {
            displayItems = sortedSales.slice(0, 5);
            isRealSales = true;
        } else if (menus.length > 0) {
            displayItems = menus.slice(0, 5).map(m => ({
                name: m.name,
                qtySold: 0,
                price: m.price,
                category: m.category || 'Specialty',
                image: m.image,
                dietaryPreference: m.dietaryPreference || 'veg',
                _id: m._id
            }));
        }

        if (displayItems.length === 0) {
            popularContainer.innerHTML = `<div style="color:var(--text-dim); padding:20px; text-align:center;">No dishes available in database.</div>`;
        } else {
            popularContainer.innerHTML = displayItems.map((item, idx) => {
                const rankClass = idx === 0 ? 'top-1' : (idx === 1 ? 'top-2' : (idx === 2 ? 'top-3' : ''));
                const salesBadge = isRealSales 
                    ? `<span class="badge" style="background:rgba(240,78,35,0.14); color:var(--brand-orange); font-size:10px; font-weight:800; border:1px solid rgba(240,78,35,0.3);">🔥 ${item.qtySold} Sold</span>`
                    : `<span class="badge" style="background:rgba(255,255,255,0.06); color:var(--text-muted); font-size:10px;">Catalog</span>`;

                return `
                    <div class="popular-item-row" onclick="${item._id ? `editMenu('${item._id}')` : ''}" style="cursor:pointer;" title="View & edit dish details">
                        <div class="popular-item-left">
                            <span class="rank-badge ${rankClass}">${idx + 1}</span>
                            <img src="${item.image || 'images/logo.png'}" alt="${item.name}" class="popular-item-img" onerror="this.src='images/logo.png'">
                            <div>
                                <span class="popular-item-name" style="display:flex; align-items:center; gap:6px;">
                                    <span>${item.dietaryPreference === 'non-veg' ? '🔴' : '🟢'}</span>
                                    <strong style="color:#fff;">${item.name}</strong>
                                    ${salesBadge}
                                </span>
                                <span style="font-size:11px; color:var(--text-dim);">${item.category || 'Food'}</span>
                            </div>
                        </div>
                        <div style="text-align:right;">
                            <div class="popular-item-orders" style="color:var(--brand-gold); font-weight:900;">₹${item.price}</div>
                            ${isRealSales ? `<div style="font-size:10.5px; color:#22c55e; font-weight:700;">₹${item.totalRevenue} Total</div>` : ''}
                        </div>
                    </div>
                `;
            }).join('');
        }
    }

    // 5. Top Loyal Customers Widget (Aggregated from Orders DB by Phone)
    const topCustTbody = document.getElementById('dashboard-top-customers-tbody');
    if (topCustTbody) {
        const customerMap = {};
        (window.cachedOrders || []).forEach(ord => {
            const rawPhone = (ord.customerPhone || ord.whatsappPhone || '').replace(/\D/g, '').slice(-10);
            if (!rawPhone) return;
            if (!customerMap[rawPhone]) {
                customerMap[rawPhone] = {
                    phone: rawPhone,
                    displayPhone: ord.customerPhone || ord.whatsappPhone || rawPhone,
                    name: ord.customerName || 'Customer',
                    orderCount: 0,
                    totalSpend: 0,
                    lastItems: '',
                    latestOrderId: ord._id || ''
                };
            }
            customerMap[rawPhone].orderCount += 1;
            const orderTotal = Number(ord.finalTotal || ord.total || ord.subtotal || 0);
            customerMap[rawPhone].totalSpend += orderTotal;
            if (ord.customerName && (!customerMap[rawPhone].name || customerMap[rawPhone].name === 'Customer')) {
                customerMap[rawPhone].name = ord.customerName;
            }
            if (ord.items && ord.items.length > 0 && !customerMap[rawPhone].lastItems) {
                customerMap[rawPhone].lastItems = ord.items.map(i => `${i.quantity}x ${i.name}`).join(', ');
            }
        });

        const sortedCustomers = Object.values(customerMap)
            .sort((a, b) => b.orderCount - a.orderCount || b.totalSpend - a.totalSpend);

        const topCustCards = document.getElementById('dashboard-top-customers-cards');

        if (sortedCustomers.length === 0) {
            topCustTbody.innerHTML = `<tr><td colspan="5" style="text-align:center; color:var(--text-dim); padding:24px;">No customer order history yet</td></tr>`;
            if (topCustCards) topCustCards.innerHTML = `<div style="text-align:center; color:var(--text-dim); padding:16px;">No customer order history yet</div>`;
        } else {
            const topList = sortedCustomers.slice(0, 7);
            
            // Desktop Table
            topCustTbody.innerHTML = topList.map((c, idx) => {
                const rankBadge = idx === 0 ? '🥇 1' : (idx === 1 ? '🥈 2' : (idx === 2 ? '🥉 3' : `#${idx + 1}`));
                const rankColor = idx === 0 ? 'var(--brand-gold)' : (idx === 1 ? '#e2e8f0' : (idx === 2 ? '#f59e0b' : 'var(--text-dim)'));
                return `
                    <tr>
                        <td style="font-weight:900; color:${rankColor}; font-size:12px;">${rankBadge}</td>
                        <td>
                            <div style="font-weight:800; color:#fff; font-size:13px;">${c.name}</div>
                            <div style="font-size:11px; color:var(--text-dim); font-family:monospace;">+91 ${c.displayPhone}</div>
                            ${c.lastItems ? `<div style="font-size:11px; color:var(--brand-gold); max-width:180px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; margin-top:2px;" title="Recent Items: ${c.lastItems}">🛍️ ${c.lastItems}</div>` : ''}
                        </td>
                        <td>
                            <span class="badge" style="background:rgba(240,78,35,0.12); color:var(--brand-orange); border:1px solid rgba(240,78,35,0.25); font-weight:800;">
                                🔥 ${c.orderCount} ${c.orderCount === 1 ? 'Order' : 'Orders'}
                            </span>
                        </td>
                        <td style="color:var(--brand-gold); font-weight:800; font-size:13px;">
                            ₹${c.totalSpend.toLocaleString('en-IN')}
                        </td>
                        <td>
                            <div style="display:flex; gap:6px; align-items:center;">
                                <a href="tel:${c.phone}" class="btn btn-sm btn-secondary" style="padding:4px 8px; font-size:11px; text-decoration:none;" title="Call Customer">
                                    📞
                                </a>
                                <a href="https://wa.me/91${c.phone}" target="_blank" class="btn btn-sm btn-secondary" style="padding:4px 8px; font-size:11px; background:rgba(37,211,102,0.12); border-color:rgba(37,211,102,0.3); color:#4ade80; text-decoration:none;" title="WhatsApp Customer">
                                    💬
                                </a>
                            </div>
                        </td>
                    </tr>
                `;
            }).join('');

            // Mobile Cards (Clean & Compact)
            if (topCustCards) {
                topCustCards.innerHTML = topList.map((c, idx) => {
                    const rankBadge = idx === 0 ? '🥇 1' : (idx === 1 ? '🥈 2' : (idx === 2 ? '🥉 3' : `#${idx + 1}`));
                    return `
                        <div class="mobile-loyal-customer-card">
                            <div class="mobile-loyal-cust-header">
                                <div style="display:flex; align-items:center; gap:8px;">
                                    <span style="font-weight:900; font-size:13px;">${rankBadge}</span>
                                    <div>
                                        <div style="font-weight:700; color:#fff; font-size:13.5px;">${c.name}</div>
                                        <div style="font-size:11px; color:var(--text-dim);">+91 ${c.displayPhone}</div>
                                    </div>
                                </div>
                                <span class="badge" style="background:rgba(240,78,35,0.12); color:var(--brand-orange); border:1px solid rgba(240,78,35,0.25); font-weight:800; font-size:10.5px;">
                                    🔥 ${c.orderCount} ${c.orderCount === 1 ? 'Order' : 'Orders'}
                                </span>
                            </div>
                            ${c.lastItems ? `<div style="font-size:11.5px; color:var(--brand-gold); background:rgba(0,0,0,0.25); padding:5px 8px; border-radius:6px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">🛍️ ${c.lastItems}</div>` : ''}
                            <div class="mobile-loyal-cust-actions">
                                <span style="color:var(--brand-gold); font-weight:800; font-size:13px;">Total Spend: ₹${c.totalSpend.toLocaleString('en-IN')}</span>
                                <div style="display:flex; gap:6px;">
                                    <a href="tel:${c.phone}" class="mobile-phone-btn call" style="width:28px; height:28px; font-size:11px;">📞</a>
                                    <a href="https://wa.me/91${c.phone}" target="_blank" class="mobile-phone-btn wa" style="width:28px; height:28px; font-size:11px;">💬</a>
                                </div>
                            </div>
                        </div>
                    `;
                }).join('');
            }
        }
    }

    // 6. Operating Hours Table (7-day schedule from DB)
    const scheduleTbody = document.getElementById('dashboard-schedule-tbody');
    if (scheduleTbody && settings && settings.schedule) {
        const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
        scheduleTbody.innerHTML = days.map(day => {
            const d = settings.schedule[day] || { isOpen: true, openTime: '09:00', closeTime: '22:00' };
            const dayCap = day.charAt(0).toUpperCase() + day.slice(1);
            return `
                <tr>
                    <td><strong>${dayCap}</strong></td>
                    <td>${d.isOpen ? d.openTime : '—'}</td>
                    <td>${d.isOpen ? d.closeTime : '—'}</td>
                    <td><span class="badge ${d.isOpen ? 'active' : 'cancelled'}">${d.isOpen ? 'Open' : 'Closed'}</span></td>
                    <td><button class="btn-sm btn-secondary" onclick="openScheduleModal('cloud')">✏️</button></td>
                </tr>
            `;
        }).join('');
    }

    // 7. Manage Banners Grid (Live Announcements from DB)
    const bannersGrid = document.getElementById('dashboard-banners-grid');
    if (bannersGrid) {
        if (announcements.length === 0) {
            bannersGrid.innerHTML = `
                <div style="grid-column: 1/-1; text-align:center; padding:30px; background:var(--bg-surface); border-radius:var(--radius-md); border:1px dashed var(--border-card);">
                    <div style="font-size:24px; margin-bottom:8px;">📢</div>
                    <p style="color:var(--text-dim); margin-bottom:12px;">No announcement banners in database yet.</p>
                    <button class="btn btn-sm btn-primary" onclick="openAnnouncementModal()">+ Upload First Banner</button>
                </div>
            `;
        } else {
            bannersGrid.innerHTML = announcements.map(ann => `
                <div class="banner-preview-card" onclick="switchToCmsTab('announcements-tab')" title="${ann.title || 'Banner'}">
                    <img src="${ann.image || 'images/hero-banner.webp'}" class="banner-preview-img" alt="${ann.title || 'Banner'}" onerror="this.src='images/logo.png'">
                </div>
            `).join('');
        }
    }

    // 8. Recent Live Website Orders Table (Real orders from DB)
    const recentOrdersTbody = document.getElementById('dashboard-recent-orders-tbody');
    const recentOrdersCards = document.getElementById('dashboard-recent-orders-cards');

    if (recentOrdersTbody || recentOrdersCards) {
        const orders = window.cachedOrders || [];
        if (orders.length === 0) {
            if (recentOrdersTbody) recentOrdersTbody.innerHTML = `<tr><td colspan="6" style="text-align:center; color:var(--text-dim); padding:24px;">No live website orders received yet</td></tr>`;
            if (recentOrdersCards) recentOrdersCards.innerHTML = `<div style="text-align:center; color:var(--text-dim); padding:16px;">No live website orders received yet</div>`;
        } else {
            const recent = orders.slice(0, 5);

            // Desktop Table
            if (recentOrdersTbody) {
                recentOrdersTbody.innerHTML = recent.map(ord => {
                    const shortId = ord._id ? String(ord._id).slice(-6).toUpperCase() : 'LW-ORD';
                    const itemsStr = (ord.items || []).map(it => `${it.quantity}x ${it.name}`).join(', ') || 'Items';
                    const total = ord.finalTotal || ord.subtotal || 0;
                    const status = (ord.status || 'pending').toLowerCase();
                    const statusBadge = status === 'delivered' ? 'badge-open' : (status === 'cancelled' ? 'badge-closed' : (status === 'accepted' || status === 'confirmed' ? 'badge-active' : (status === 'dispatched' ? 'badge-info' : 'badge-new')));

                    return `
                        <tr onclick="window.openOrderQuickModal('${ord._id}')" style="cursor:pointer;" title="Click to view & manage order">
                            <td style="font-family:monospace; font-weight:900; color:var(--brand-orange);">#${shortId}</td>
                            <td>
                                <div style="font-weight:700; color:#fff;">${ord.customerName || 'Customer'}</div>
                                <div style="font-size:11px; color:var(--text-dim);">${ord.customerPhone || ''}</div>
                            </td>
                            <td style="max-width:180px; font-size:12px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${itemsStr}">${itemsStr}</td>
                            <td style="font-weight:900; color:var(--brand-gold);">₹${total}</td>
                            <td><span class="badge ${statusBadge}">${window.getAdminOrderStatusLabel(ord)}</span></td>
                            <td onclick="event.stopPropagation();">
                                <button type="button" class="btn btn-sm btn-primary" style="padding:4px 10px; font-size:11px; font-weight:700; background:var(--brand-orange); color:#000;" onclick="window.openOrderQuickModal('${ord._id}')">
                                    👁️ Manage
                                </button>
                            </td>
                        </tr>
                    `;
                }).join('');
            }

            // Mobile Cards (Zero horizontal scroll)
            if (recentOrdersCards) {
                recentOrdersCards.innerHTML = recent.map(ord => {
                    const shortId = ord._id ? String(ord._id).slice(-6).toUpperCase() : 'LW-ORD';
                    const itemsStr = (ord.items || []).map(it => `${it.quantity}x ${it.name}`).join(', ') || 'Items';
                    const total = ord.finalTotal || ord.subtotal || 0;
                    const status = (ord.status || 'pending').toLowerCase();
                    const statusBadge = status === 'delivered' ? 'badge-open' : (status === 'cancelled' ? 'badge-closed' : (status === 'accepted' || status === 'confirmed' ? 'badge-active' : (status === 'dispatched' ? 'badge-info' : 'badge-new')));

                    return `
                        <div class="mobile-dashboard-order-card" onclick="window.openOrderQuickModal('${ord._id}')">
                            <div class="mobile-dashboard-order-header">
                                <span style="font-family:var(--font-mono); font-weight:800; color:var(--brand-orange); font-size:13.5px;">#${shortId}</span>
                                <span class="badge ${statusBadge}" style="font-size:10px;">${window.getAdminOrderStatusLabel(ord)}</span>
                            </div>
                            <div style="display:flex; justify-content:space-between; align-items:center;">
                                <div style="font-weight:700; color:#fff; font-size:13.5px;">${ord.customerName || 'Customer'}</div>
                                <span style="font-weight:800; color:var(--brand-gold); font-size:14px;">₹${total}</span>
                            </div>
                            <div style="font-size:12px; color:var(--text-dim); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">🛒 ${itemsStr}</div>
                            <div class="mobile-dashboard-order-footer" onclick="event.stopPropagation();">
                                <span style="font-size:11px; color:var(--text-muted);">${ord.customerPhone || ''}</span>
                                <button type="button" class="btn btn-sm btn-primary" style="padding:4px 10px; font-size:11px; font-weight:700; background:var(--brand-orange); color:#000;" onclick="window.openOrderQuickModal('${ord._id}')">
                                    👁️ Manage
                                </button>
                            </div>
                        </div>
                    `;
                }).join('');
            }
        }
    }

    // 9. Real Activity Feed from DB status
    const actFeed = document.getElementById('dashboard-activity-feed');
    if (actFeed) {
        actFeed.innerHTML = `
            <div class="activity-feed-item">
                <div class="activity-icon-box">🍽️</div>
                <div class="activity-content">
                    <div class="activity-title">Menu Catalog Synced</div>
                    <div class="activity-desc">${totalMenu} dishes live across ${totalCat} categories in database.</div>
                </div>
                <span class="activity-time">Live</span>
            </div>
            <div class="activity-feed-item">
                <div class="activity-icon-box">🕒</div>
                <div class="activity-content">
                    <div class="activity-title">Store Schedule Active</div>
                    <div class="activity-desc">Cloud Kitchen 7-day schedule verified and running.</div>
                </div>
                <span class="activity-time">Synced</span>
            </div>
            <div class="activity-feed-item">
                <div class="activity-icon-box">📢</div>
                <div class="activity-content">
                    <div class="activity-title">Promotions & Banners</div>
                    <div class="activity-desc">${totalBanners} announcement banners and ${totalCoupons} promo codes live.</div>
                </div>
                <span class="activity-time">Active</span>
            </div>
            <div class="activity-feed-item">
                <div class="activity-icon-box">🌐</div>
                <div class="activity-content">
                    <div class="activity-title">Website Status Online</div>
                    <div class="activity-desc">Littiwale Desi Swag public ordering portal is live.</div>
                </div>
                <span class="activity-time">OK</span>
            </div>
        `;
    }
};

// =======================
// MODALS LOGIC
// =======================
function openModal(modalId) {
    document.getElementById(modalId).classList.add('show');
}

function closeModal(modalId) {
    document.getElementById(modalId).classList.remove('show');
    const form = document.getElementById(modalId).querySelector('form');
    if (form) form.reset();
    
    // Clear image preview for menu
    if (modalId === 'menu-modal') {
        document.getElementById('menu-image-preview').innerHTML = '';
        document.getElementById('menu-image-preview').style.display = 'none';
        document.getElementById('lw-preview-img').src = '';
        document.getElementById('lw-preview-img').style.display = 'none';
        document.getElementById('lw-preview-placeholder').style.display = 'flex';
        
        currentBase64Image = '';
        document.getElementById('menu-id').value = '';
        document.getElementById('menu-modal-title').textContent = 'Add Menu Item';
        document.getElementById('menu-name').value = '';
        document.getElementById('menu-price').value = '';
        document.getElementById('menu-desc').value = '';
        document.getElementById('menu-variant').value = '';
        document.getElementById('menu-options-list').replaceChildren();
        document.getElementById('menu-variants-list').replaceChildren();
        document.querySelector('input[name="menu-diet"][value="veg"]').checked = true;
        document.getElementById('menu-spicy').checked = false;
        document.querySelector('input[name="menu-avail-input"][value="true"]').checked = true;
        document.querySelector('input[name="menu-location-avail"][value="both"]').checked = true;
        document.getElementById('menu-prep-time').value = '';
        document.getElementById('menu-tag-input').value = '';
        updateLivePreview();
    }
    if (modalId === 'category-modal') {
        document.getElementById('category-id').value = '';
        document.getElementById('category-name').value = '';
        document.getElementById('category-order').value = '1';
        document.getElementById('category-location').value = 'cloud_only';
        document.getElementById('category-parent-id').value = '';
        document.querySelector('#category-form button[type="submit"]').textContent = 'ADD';
    }
    if (modalId === 'announcement-modal') {
        document.getElementById('announcement-id').value = '';
        document.getElementById('announcement-modal-title').textContent = 'Add Announcement';
    }
    if (modalId === 'coupon-modal') {
        document.getElementById('coupon-id').value = '';
        document.getElementById('coupon-modal-title').textContent = 'Add Coupon';
    }
}

// =======================
// MENU LOGIC & LIVE PREVIEW
// =======================
let currentBase64Image = '';

function updateLivePreview() {
    try {
        const name = document.getElementById('menu-name')?.value || 'Special Ghee Litti';
        const price = document.getElementById('menu-price')?.value || '120';
        const desc = document.getElementById('menu-desc')?.value || 'Authentic roasted litti served with delicious desi accompaniments.';
        const diet = document.querySelector('input[name="menu-diet"]:checked')?.value || 'veg';
        const locAvail = document.querySelector('input[name="menu-location-avail"]:checked')?.value || 'both';

        const titleEl = document.getElementById('lw-preview-title');
        if (titleEl) {
            titleEl.innerHTML = `<span id="lw-preview-diet-icon">${diet === 'non-veg' ? '🔴' : '🟢'}</span> ${name}`;
        }
        const priceEl = document.getElementById('lw-preview-price');
        if (priceEl) priceEl.textContent = `₹${price}`;

        const descEl = document.getElementById('lw-preview-desc');
        if (descEl) descEl.textContent = desc;

        const badgeEl = document.getElementById('lw-preview-badge');
        if (badgeEl) {
            badgeEl.textContent = locAvail === 'cloud_only' ? '☁️ CLOUD' : locAvail === 'outlet_only' ? '🏪 OUTLET' : '🌐 BOTH';
        }
    } catch(e) {}
}

document.getElementById('menu-name')?.addEventListener('input', updateLivePreview);
document.getElementById('menu-price')?.addEventListener('input', updateLivePreview);
document.getElementById('menu-desc')?.addEventListener('input', updateLivePreview);
document.getElementById('menu-category')?.addEventListener('change', updateLivePreview);
document.querySelectorAll('input[name="menu-diet"]').forEach(r => r.addEventListener('change', updateLivePreview));
document.getElementById('menu-spicy')?.addEventListener('change', updateLivePreview);
document.querySelectorAll('input[name="menu-avail-input"]').forEach(r => r.addEventListener('change', updateLivePreview));
document.querySelectorAll('input[name="menu-location-avail"]').forEach(r => r.addEventListener('change', updateLivePreview));
document.getElementById('menu-prep-time')?.addEventListener('input', updateLivePreview);

document.getElementById('menu-image').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (file) {
        // Show loading state
        const previewDiv = document.getElementById('menu-image-preview');
        previewDiv.innerHTML = `<div style="display:flex;align-items:center;justify-content:center;height:100%;color:#9ca3af;font-size:12px;">Compressing...</div>`;
        previewDiv.style.display = 'block';

        try {
            window.showUploadProgress(25, 'Compressing dish image...');
            // Compress image to max 800px width WebP
            const compressed = await compressImage(file, 800, 0.7);
            currentBase64Image = compressed;
            window.showUploadProgress(100, 'Image ready to save');
            window.hideUploadProgress(700);
            
            // Left Form Preview
            previewDiv.innerHTML = `<img src="${currentBase64Image}" style="width:100%; height:100%; object-fit:cover;">`;
            
            // Right Live Preview
            document.getElementById('lw-preview-img').src = currentBase64Image;
            document.getElementById('lw-preview-img').style.display = 'block';
            document.getElementById('lw-preview-placeholder').style.display = 'none';
        } catch(err) {
            window.hideUploadProgress(300);
            // Fallback
            const reader = new FileReader();
            reader.onloadend = () => {
                currentBase64Image = reader.result;
                previewDiv.innerHTML = `<img src="${currentBase64Image}" style="width:100%; height:100%; object-fit:cover;">`;
                document.getElementById('lw-preview-img').src = currentBase64Image;
                document.getElementById('lw-preview-img').style.display = 'block';
                document.getElementById('lw-preview-placeholder').style.display = 'none';
            };
            reader.readAsDataURL(file);
        }
    }
});

async function fetchAndRenderMenu() {
    const t0 = Date.now();
    try {
        const menus = await apiCall('/menu');
        window.cachedMenuItems = menus || [];
        window.isMenuFetchDone = true;
        try {
            localStorage.setItem('lw_admin_menu_cache', JSON.stringify(menus || []));
        } catch(e) {}
        
        console.log(`%c⚡ [LITTIWALE ADMIN] Menu loaded in ${Date.now() - t0}ms (${(menus || []).length} items)`, 'color:#10b981; font-weight:bold;');
        
        // Update stats across dashboard and sidebar
        const liveCount = (menus || []).filter(m => m.isAvailable !== false).length;
        const totalCount = (menus || []).length;
        
        const sideCountEl = document.getElementById('sidebar-menu-count');
        if (sideCountEl) sideCountEl.textContent = totalCount;

        if (typeof window.renderFeaturedOverrideSlotRows === 'function') {
            window.renderFeaturedOverrideSlotRows();
        }
        
        const kpiMenuEl = document.getElementById('kpi-menu-count');
        if (kpiMenuEl) kpiMenuEl.textContent = liveCount || totalCount;
        
        const modMenuEl = document.getElementById('module-menu-stat');
        if (modMenuEl) modMenuEl.textContent = `${liveCount || totalCount} Items Active`;

        updateCategoryFilterOptions();
        renderMenuGrid();
        if (typeof renderDynamicDashboard === 'function') renderDynamicDashboard();
    } catch (e) { console.error(e); }
}

// Backwards compatibility alias
// loadMenu function defined at top

function updateCategoryFilterOptions() {
    const locFilter = document.getElementById('menu-filter-location')?.value || 'all';
    
    // Find all unique categories available in the selected location
    const availableCategories = new Set();
    const categories = window.cachedCategories || [];
    
    categories.filter(cat => !cat.parentId).forEach(cat => {
        if (cat.name && (cat.name === 'Craziest Deals of the Hour' || cat.name.toLowerCase().includes('craziest deal'))) return;
        if (locFilter === 'all' || cat.locationAvailability === locFilter || cat.locationAvailability === 'both' || !cat.locationAvailability) {
            availableCategories.add(cat.name);
        }
    });

    const catSelect = document.getElementById('menu-filter-category');
    if (!catSelect) return;
    
    const currentVal = catSelect.value;
    catSelect.innerHTML = '<option value="all">All Categories</option>';
    
    Array.from(availableCategories).sort().forEach(cat => {
        const opt = document.createElement('option');
        opt.value = cat;
        opt.textContent = cat;
        catSelect.appendChild(opt);
    });

    // Restore previous selection if it's still available
    if (availableCategories.has(currentVal)) {
        catSelect.value = currentVal;
    } else {
        catSelect.value = 'all';
    }
}

function getMenuDietaryPreference(item) {
    const preference = String(item.dietaryPreference || '').toLowerCase();
    if (preference === 'non-veg' || preference === 'nonveg') return 'non-veg';
    if (preference === 'egg') return 'egg';
    if (preference === 'veg') return 'veg';
    if (item.isNonVeg === true || item.veg === 'nonveg') return 'non-veg';
    return 'veg';
}

function getAdminDietarySortRank(item) {
    const pref = getMenuDietaryPreference(item);
    const nameLower = String(item?.name || '').toLowerCase();
    if (/\b(chicken|murgh|murg|mutton|goat|keema|fish|machli|prawn|shrimp|laham|seekh|kebab|kabab|shawarma)\b/.test(nameLower) || /non[- ]?veg/.test(nameLower)) {
        return 2;
    }
    if (!nameLower.includes('eggless') && (pref === 'egg' || /\begg\b/.test(nameLower))) {
        return 1;
    }
    if (pref === 'non-veg') return 2;
    return 0;
}

function getAdminLowestInStockPrice(item) {
    const vars = Array.isArray(item?.variants) ? item.variants : [];
    if (vars.length > 0) {
        const inStockPrices = vars
            .filter(v => v && v.isAvailable !== false)
            .map(v => Number(v.price))
            .filter(p => Number.isFinite(p) && p >= 0);
        if (inStockPrices.length) return Math.min(...inStockPrices);
        const allPrices = vars
            .map(v => Number(v?.price))
            .filter(p => Number.isFinite(p) && p >= 0);
        if (allPrices.length) return Math.min(...allPrices);
    }
    return Number(item?.price) || 0;
}

function getMenuNonVegGroup(item) {
    const searchText = `${item.name || ''} ${item.category || ''} ${item.subcategory || ''}`.toLowerCase();
    if (/\b(chicken|murgh|murg)\b/.test(searchText)) return 0;
    if (/\b(mutton|goat|keema)\b/.test(searchText)) return 1;
    if (/\b(fish|machli)\b/.test(searchText)) return 2;
    if (/\b(prawn|shrimp)\b/.test(searchText)) return 3;
    if (/\begg\b/.test(searchText)) return 4;
    return 5;
}

function renderMenuGrid(searchQuery = '') {
    const container = document.getElementById('menu-grid-container');
    if (!container) return; // Prevent error if run before DOM update
    container.innerHTML = '';
    
    const locFilter = document.getElementById('menu-filter-location')?.value || 'all';
    const catFilter = document.getElementById('menu-filter-category')?.value || 'all';
    const dietFilter = document.getElementById('menu-filter-diet')?.value || 'all';
    const q = (searchQuery || '').toLowerCase().trim();

    // Filter items by location, category and diet
    let filteredMenus = window.cachedMenuItems.filter(item => {
        // Exclude Craziest Deals from standard Menu Tab (they belong exclusively to Media & Content -> Craziest Deals)
        if (item.category === 'Craziest Deals of the Hour' || (item.category && item.category.toLowerCase().includes('craziest deal')) || item.isCraziestDeal === true) return false;
        let matchLoc = (locFilter === 'all' || item.locationAvailability === locFilter || item.locationAvailability === 'both');
        let matchCat = (catFilter === 'all' || item.category === catFilter || (!item.category && catFilter === 'Uncategorized'));
        const dietaryPreference = getMenuDietaryPreference(item);
        let matchDiet = (dietFilter === 'all' || dietaryPreference === dietFilter);
        return matchLoc && matchCat && matchDiet;
    });

    if (q && typeof window.smartMenuSearchEngine === 'function') {
        filteredMenus = window.smartMenuSearchEngine(filteredMenus, q);
    } else if (q) {
        filteredMenus = filteredMenus.filter(item => (item.name && item.name.toLowerCase().includes(q)) || (item.category && item.category.toLowerCase().includes(q)));
    }

    if (filteredMenus.length === 0) {
        container.innerHTML = `<div style="color:#6b7280; text-align:center; padding:40px;">${q ? `No dishes matching "${q}" found.` : 'No items match the selected filters.'}</div>`;
        return;
    }

    // Group by category
    const grouped = {};
    filteredMenus.forEach(item => {
        const cat = item.category || 'Uncategorized';
        if (!grouped[cat]) grouped[cat] = [];
        grouped[cat].push(item);
    });

    // Sort categories by displayOrder
    const sortedCategories = Object.keys(grouped).sort((a, b) => {
        const catA = (window.cachedCategories || []).find(c => c.name === a) || { displayOrder: 999 };
        const catB = (window.cachedCategories || []).find(c => c.name === b) || { displayOrder: 999 };
        const orderA = Number.isFinite(Number(catA.displayOrder)) ? Number(catA.displayOrder) : 999;
        const orderB = Number.isFinite(Number(catB.displayOrder)) ? Number(catB.displayOrder) : 999;
        return orderA - orderB
            || a.localeCompare(b);
    });

    // Render each category, then its subcategories with veg items before non-veg.
    for (const category of sortedCategories) {
            const items = grouped[category] || [];
            const section = document.createElement('div');
            
            const catObj = (window.cachedCategories || []).find(c => c.name === category);
            const orderStr = (catObj && catObj.displayOrder !== undefined && catObj.displayOrder !== null) ? `<span style="font-size:12px; font-weight:800; color:#9ca3af; background:#12141b; padding:4px 8px; border-radius:6px; border:1px solid #252830;">#${catObj.displayOrder}</span>` : '';

            // Category Header
            const header = document.createElement('div');
            header.style.display = 'flex';
            header.style.alignItems = 'center';
            header.style.flexWrap = 'wrap';
            header.style.gap = '12px';
            header.style.marginBottom = '16px';
            header.innerHTML = `
                <div style="display:flex; align-items:center; gap:8px; min-width:0; flex-wrap:wrap;">
                    ${orderStr}
                    <h3 style="font-size:18px; font-weight:800; color:#fff; margin:0;">${category}</h3>
                </div>
                <span style="font-size:12px; font-weight:700; color:#9ca3af; background:#1a1c23; padding:4px 10px; border-radius:99px; border:1px solid #2e3140;">${items.length} items</span>
            `;
            section.appendChild(header);

            const groupedSubcategories = {};
            items.forEach(item => {
                const subcategory = item.subcategory || 'No subcategory';
                if (!groupedSubcategories[subcategory]) groupedSubcategories[subcategory] = [];
                groupedSubcategories[subcategory].push(item);
            });
            const sortedSubcategories = Object.keys(groupedSubcategories).sort((a, b) => {
                if (a === 'No subcategory') return 1;
                if (b === 'No subcategory') return -1;
                const parentCategory = (window.cachedCategories || []).find(c => c.name === category);
                const subcatA = (window.cachedCategories || []).find(c => c.name === a && (!parentCategory || c.parentId === parentCategory._id || c.parentId === parentCategory.id));
                const subcatB = (window.cachedCategories || []).find(c => c.name === b && (!parentCategory || c.parentId === parentCategory._id || c.parentId === parentCategory.id));
                const orderA = Number.isFinite(Number(subcatA?.displayOrder)) ? Number(subcatA.displayOrder) : 999;
                const orderB = Number.isFinite(Number(subcatB?.displayOrder)) ? Number(subcatB.displayOrder) : 999;
                return orderA - orderB
                    || a.localeCompare(b);
            });

            sortedSubcategories.forEach(subcategory => {
                const subcategoryItems = groupedSubcategories[subcategory]
                    .map((item, idx) => ({ item, idx }))
                    .sort((a, b) => {
                        const dietDiff = getAdminDietarySortRank(a.item) - getAdminDietarySortRank(b.item);
                        if (dietDiff !== 0) return dietDiff;
                        const priceDiff = getAdminLowestInStockPrice(a.item) - getAdminLowestInStockPrice(b.item);
                        if (priceDiff !== 0) return priceDiff;
                        return a.idx - b.idx;
                    })
                    .map(entry => entry.item);
                const subcategorySection = document.createElement('div');
                subcategorySection.style.marginBottom = '20px';

                const subcategoryHeader = document.createElement('h4');
                subcategoryHeader.textContent = subcategory;
                subcategoryHeader.style.cssText = 'font-size:14px; font-weight:700; color:#cbd5e1; margin:0 0 12px; padding-left:2px;';
                subcategorySection.appendChild(subcategoryHeader);

                const grid = document.createElement('div');
                grid.style.display = 'grid';
                grid.style.gridTemplateColumns = 'repeat(auto-fill, minmax(min(100%, 260px), 1fr))';
                grid.style.gap = '20px';

                subcategoryItems.forEach(item => {
                const card = document.createElement('div');
                card.style.background = '#12141b';
                card.style.border = '1px solid #252830';
                card.style.borderRadius = '16px';
                card.style.overflow = 'hidden';
                card.style.display = 'flex';
                card.style.flexDirection = 'column';
                card.style.position = 'relative';

                let locBadge = '';
                if (item.locationAvailability === 'cloud_only') locBadge = '☁️ CLOUD ONLY';
                else if (item.locationAvailability === 'outlet_only') locBadge = '🏪 OUTLET ONLY';
                else locBadge = '🌐 BOTH LOCATIONS';
                const pricedVariants = Array.isArray(item.variants) ? item.variants : [];

                card.innerHTML = `
                    <div style="width:100%; height:180px; background:#1a1c23; position:relative;">
                        ${item.image ? `<img src="${item.image}" style="width:100%; height:100%; object-fit:cover;">` : `<div style="width:100%; height:100%; display:flex; align-items:center; justify-content:center; color:#4b5563;">No Image</div>`}
                        <div style="position:absolute; top:12px; right:12px; background:rgba(255,255,255,0.9); color:#000; font-size:9px; font-weight:900; padding:4px 8px; border-radius:6px; text-transform:uppercase; letter-spacing:1px; box-shadow:0 4px 12px rgba(0,0,0,0.2);">
                            ${locBadge}
                        </div>
                    </div>
                    <div style="padding:16px; flex:1; display:flex; flex-direction:column;">
                        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px; margin-bottom:8px;">
                            <h4 style="font-size:15px; font-weight:800; color:#fff; margin:0; line-height:1.3;">
                                <span style="font-size:12px; margin-right:4px;">${getMenuDietaryPreference(item) === 'non-veg' ? '🔴' : '🟢'}</span>
                                ${item.name}
                            </h4>
                            <div style="text-align:right; flex-shrink:0;">
                                <span style="font-size:16px; font-weight:900; color:#f59e0b;">₹${item.price}</span>
                                ${pricedVariants.length ? `<div style="font-size:10px; color:#9ca3af; margin-top:3px;">${pricedVariants.map(variant => `${variant.label} ₹${variant.price}`).join(' · ')}</div>` : ''}
                            </div>
                        </div>
                        
                        <div style="display:flex; gap:8px; margin-top:auto; padding-top:16px; border-top:1px solid #1e2130;">
                            <button onclick="editMenu('${item._id}')" style="flex:1; background:rgba(255,255,255,0.05); border:1px solid #2e3140; color:#e5e7eb; padding:8px; border-radius:8px; font-size:12px; font-weight:700; cursor:pointer; transition:all 0.2s;" onmouseover="this.style.background='rgba(255,255,255,0.1)'" onmouseout="this.style.background='rgba(255,255,255,0.05)'">✏️ Edit</button>
                            <button onclick="toggleMenuStock('${item._id}', ${item.isAvailable})" style="flex:1; cursor:pointer; background:transparent; border:1px solid ${item.isAvailable ? 'rgba(34,197,94,0.3)' : 'rgba(239,68,68,0.3)'}; color:${item.isAvailable ? '#22c55e' : '#ef4444'}; padding:8px; border-radius:8px; font-size:12px; font-weight:700; transition:all 0.2s;" onmouseover="this.style.background='${item.isAvailable ? 'rgba(34,197,94,0.1)' : 'rgba(239,68,68,0.1)'}'" onmouseout="this.style.background='transparent'">${item.isAvailable ? '🟢 In Stock' : '🔴 Out of Stock'}</button>
                            <button onclick="deleteMenu('${item._id}')" style="background:rgba(239,68,68,0.1); border:1px solid rgba(239,68,68,0.2); color:#ef4444; padding:8px 12px; border-radius:8px; cursor:pointer; transition:all 0.2s;" onmouseover="this.style.background='rgba(239,68,68,0.2)'" onmouseout="this.style.background='rgba(239,68,68,0.1)'">🗑</button>
                        </div>
                    </div>
                `;
                grid.appendChild(card);
            });
                subcategorySection.appendChild(grid);
                section.appendChild(subcategorySection);
            });
            container.appendChild(section);
        }
}

document.getElementById('menu-filter-location')?.addEventListener('change', () => {
    updateCategoryFilterOptions();
    renderMenuGrid();
});

document.getElementById('menu-filter-category')?.addEventListener('change', () => {
    renderMenuGrid();
});

document.getElementById('menu-filter-diet')?.addEventListener('change', () => {
    renderMenuGrid();
});

function addMenuOptionRow(option = {}) {
    const container = document.getElementById('menu-options-list');
    if (!container) return;

    const row = document.createElement('div');
    row.className = 'menu-option-row';
    row.dataset.optionRowId = `menu-option-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    row.style.cssText = 'display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1.4fr) auto; gap:8px; align-items:center;';

    const label = document.createElement('input');
    label.type = 'text';
    label.className = 'form-control menu-option-label';
    label.placeholder = 'Choice name (e.g. Rice + Dal)';
    label.value = typeof option === 'string' ? option : (option.label || '');
    label.addEventListener('input', () => syncMenuOptionVariant(row, 'option'));

    const description = document.createElement('input');
    description.type = 'text';
    description.className = 'form-control menu-option-description';
    description.placeholder = 'Description (optional)';
    description.value = typeof option === 'string' ? '' : (option.desc || '');

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn btn-secondary';
    remove.textContent = '×';
    remove.setAttribute('aria-label', 'Remove choice');
    remove.title = 'Remove choice';
    remove.addEventListener('click', () => {
        removeLinkedMenuVariant(row);
        row.remove();
    });

    row.append(label, description, remove);
    container.appendChild(row);
    syncMenuOptionVariant(row, 'option');
}

function removeLinkedMenuVariant(optionRow) {
    const optionRowId = optionRow.dataset.optionRowId;
    if (!optionRowId) return;
    document.querySelector(`#menu-variants-list .menu-variant-row[data-option-row-id="${optionRowId}"]`)?.remove();
}

function syncMenuOptionVariant(optionRow, source) {
    const labelInput = optionRow.querySelector('.menu-option-label');
    const label = labelInput.value.trim();
    const optionRowId = optionRow.dataset.optionRowId;
    if (!label || !optionRowId) return;

    let variantRow = document.querySelector(`#menu-variants-list .menu-variant-row[data-option-row-id="${optionRowId}"]`);
    if (!variantRow) {
        variantRow = [...document.querySelectorAll('#menu-variants-list .menu-variant-row')]
            .find(candidate => !candidate.dataset.optionRowId
                && candidate.querySelector('.menu-variant-label').value.trim().toLowerCase() === label.toLowerCase());
        if (variantRow) {
            variantRow.dataset.optionRowId = optionRowId;
        } else {
            const basePrice = document.getElementById('menu-price').value;
            addMenuVariantRow({
                label,
                price: basePrice === '' ? '' : Number(basePrice),
                isAvailable: true
            }, optionRowId, true);
            return;
        }
    }

    const variantLabel = variantRow.querySelector('.menu-variant-label');
    if (variantLabel.value.trim() !== label) {
        if (source === 'variant') {
            labelInput.value = variantLabel.value;
        } else {
            variantLabel.value = label;
        }
    }
}

function getMenuOptionsFromEditor() {
    const rows = [...document.querySelectorAll('#menu-options-list .menu-option-row')];
    const options = [];
    for (const [index, row] of rows.entries()) {
        const label = row.querySelector('.menu-option-label').value.trim();
        const desc = row.querySelector('.menu-option-description').value.trim();
        if (!label && !desc) continue;
        if (!label) {
            showToast(`Enter a name for choice ${index + 1}.`, 'error');
            return null;
        }
        options.push(desc ? { label, desc } : label);
    }
    return options;
}

function setMenuOptionsInEditor(options) {
    const container = document.getElementById('menu-options-list');
    if (!container) return;
    container.replaceChildren();
    if (Array.isArray(options)) options.forEach(option => addMenuOptionRow(option));
}

function syncMenuVariantBasePrices() {
    const basePrice = document.getElementById('menu-price').value;
    document.querySelectorAll('#menu-variants-list .menu-variant-row[data-auto-price="true"] .menu-variant-price')
        .forEach(input => {
            input.value = basePrice;
        });
}

function syncAllMenuOptionVariants() {
    document.querySelectorAll('#menu-options-list .menu-option-row').forEach(row => {
        if (row.querySelector('.menu-option-label').value.trim()) {
            syncMenuOptionVariant(row, 'option');
        } else {
            removeLinkedMenuVariant(row);
        }
    });
}

function getExistingMenuVariantLabels() {
    const labels = new Set();
    (window.cachedMenuItems || []).forEach(item => {
        if (Array.isArray(item.variants)) {
            item.variants.forEach(variant => {
                const label = String(variant?.label || '').trim();
                if (label) labels.add(label);
            });
        }
        const label = String(item.variant || '').trim();
        if (label) labels.add(label);
    });
    return [...labels].sort((a, b) => a.localeCompare(b));
}

function showMenuPricedVariantChoices() {
    const container = document.getElementById('menu-variants-list');
    if (!container) return;
    container.querySelector('.menu-variant-choice-panel')?.remove();

    const panel = document.createElement('div');
    panel.className = 'menu-variant-choice-panel';
    panel.style.cssText = 'display:flex; flex-direction:column; gap:8px; padding:12px; border:1px solid #2e3140; border-radius:10px; background:#12141b;';

    const heading = document.createElement('strong');
    heading.textContent = 'Add an existing variant type or create a new one';
    heading.style.color = '#e5e7eb';
    panel.appendChild(heading);

    const currentLabels = new Set(
        [...container.querySelectorAll('.menu-variant-label')]
            .map(input => input.value.trim().toLowerCase())
            .filter(Boolean)
    );
    const existingLabels = getExistingMenuVariantLabels()
        .filter(label => !currentLabels.has(label.toLowerCase()));

    if (existingLabels.length) {
        const existingRow = document.createElement('div');
        existingRow.style.cssText = 'display:flex; gap:8px; align-items:center;';

        const select = document.createElement('select');
        select.className = 'form-control';
        const placeholder = document.createElement('option');
        placeholder.value = '';
        placeholder.textContent = 'Choose an existing variant type';
        select.appendChild(placeholder);
        existingLabels.forEach(label => {
            const option = document.createElement('option');
            option.value = label;
            option.textContent = label;
            select.appendChild(option);
        });

        const addExisting = document.createElement('button');
        addExisting.type = 'button';
        addExisting.className = 'btn btn-secondary';
        addExisting.textContent = 'Use Existing';
        addExisting.addEventListener('click', () => {
            if (!select.value) {
                showToast('Choose an existing variant type first.', 'error');
                return;
            }
            addMenuVariantRow({ label: select.value });
            panel.remove();
            container.querySelector('.menu-variant-row:last-of-type .menu-variant-price')?.focus();
        });
        existingRow.append(select, addExisting);
        panel.appendChild(existingRow);
    }

    const createRow = document.createElement('div');
    createRow.style.cssText = 'display:flex; gap:8px; align-items:center;';
    const createHint = document.createElement('span');
    createHint.textContent = existingLabels.length ? 'Or add a variant type not in the list.' : 'No existing variant types found.';
    createHint.style.cssText = 'flex:1; color:#9ca3af; font-size:12px;';
    const createNew = document.createElement('button');
    createNew.type = 'button';
    createNew.className = 'btn btn-secondary';
    createNew.textContent = 'Create New Variant';
    createNew.addEventListener('click', () => {
        addMenuVariantRow();
        panel.remove();
        container.querySelector('.menu-variant-row:last-of-type .menu-variant-label')?.focus();
    });
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'btn btn-secondary';
    cancel.textContent = 'Cancel';
    cancel.addEventListener('click', () => panel.remove());
    createRow.append(createHint, createNew, cancel);
    panel.appendChild(createRow);
    container.appendChild(panel);
}

function addMenuVariantRow(variant = {}, optionRowId = '', autoPrice = false) {
    const container = document.getElementById('menu-variants-list');
    if (!container) return;

    const row = document.createElement('div');
    row.className = 'menu-variant-row';
    if (optionRowId) row.dataset.optionRowId = optionRowId;
    row.dataset.autoPrice = autoPrice ? 'true' : 'false';
    row.dataset.variantImage = variant.image || '';
    row.dataset.variantDescription = variant.description || '';
    row.style.cssText = 'display:grid; grid-template-columns:minmax(0,1fr) 110px auto auto; gap:8px; align-items:center;';

    const label = document.createElement('input');
    label.type = 'text';
    label.className = 'form-control menu-variant-label';
    label.placeholder = 'Variant name (e.g. 1 Pav)';
    label.value = variant.label || '';
    label.addEventListener('input', () => {
        const linkedOption = row.dataset.optionRowId
            ? document.querySelector(`#menu-options-list .menu-option-row[data-option-row-id="${row.dataset.optionRowId}"]`)
            : null;
        if (linkedOption) syncMenuOptionVariant(linkedOption, 'variant');
    });

    const price = document.createElement('input');
    price.type = 'number';
    price.className = 'form-control menu-variant-price';
    price.placeholder = 'Price';
    price.min = '0';
    price.step = '0.01';
    price.value = variant.price ?? '';
    price.addEventListener('input', () => {
        row.dataset.autoPrice = 'false';
    });

    const stockLabel = document.createElement('label');
    stockLabel.style.cssText = 'display:flex; align-items:center; gap:4px; white-space:nowrap; font-size:11px;';
    const stock = document.createElement('input');
    stock.type = 'checkbox';
    stock.className = 'menu-variant-stock';
    stock.checked = variant.isAvailable !== false;
    stockLabel.append(stock, document.createTextNode('In stock'));

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn btn-secondary';
    remove.textContent = '×';
    remove.setAttribute('aria-label', 'Remove variant');
    remove.title = 'Remove variant';
    remove.addEventListener('click', () => {
        const linkedOption = row.dataset.optionRowId
            ? document.querySelector(`#menu-options-list .menu-option-row[data-option-row-id="${row.dataset.optionRowId}"]`)
            : null;
        linkedOption?.remove();
        row.remove();
    });

    row.append(label, price, stockLabel, remove);
    container.appendChild(row);
}

function getMenuVariantsFromEditor() {
    const rows = [...document.querySelectorAll('#menu-variants-list .menu-variant-row')];
    const variants = [];
    const labels = new Set();
    for (const [index, row] of rows.entries()) {
        const label = row.querySelector('.menu-variant-label').value.trim();
        const rawPrice = row.querySelector('.menu-variant-price').value;
        if (!label && !rawPrice) continue;
        const price = Number(rawPrice);
        if (!label || rawPrice === '' || !Number.isFinite(price) || price < 0) {
            showToast(`Enter a name and a valid price for variant ${index + 1}.`, 'error');
            return null;
        }
        const normalizedLabel = label.toLowerCase();
        if (labels.has(normalizedLabel)) {
            showToast(`Variant "${label}" is listed more than once.`, 'error');
            return null;
        }
        labels.add(normalizedLabel);
        const optionRow = row.dataset.optionRowId
            ? document.querySelector(`#menu-options-list .menu-option-row[data-option-row-id="${row.dataset.optionRowId}"]`)
            : null;
        const optionDescription = optionRow?.querySelector('.menu-option-description')?.value?.trim();
        variants.push({
            label,
            price,
            isAvailable: row.querySelector('.menu-variant-stock').checked,
            image: row.dataset.variantImage || '',
            description: optionDescription || row.dataset.variantDescription || ''
        });
    }
    return variants;
}

document.getElementById('menu-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('menu-id').value;
    syncAllMenuOptionVariants();
    const variants = getMenuVariantsFromEditor();
    if (!variants) return;
    const options = getMenuOptionsFromEditor();
    if (!options) return;
    const enteredPrice = document.getElementById('menu-price').value;
    if (!variants.length && (enteredPrice === '' || !Number.isFinite(Number(enteredPrice)) || Number(enteredPrice) < 0)) {
        showToast('Enter a valid dish price or add priced variants.', 'error');
        return;
    }
    const body = {
        name: document.getElementById('menu-name').value,
        category: document.getElementById('menu-category').value,
        subcategory: document.getElementById('menu-subcategory')?.value || '',
        price: variants.length ? Math.min(...variants.map(variant => variant.price)) : Number(enteredPrice),
        description: document.getElementById('menu-desc')?.value || '',
        variant: document.getElementById('menu-variant')?.value || '',
        variants,
        options,
        isAvailable: document.querySelector('input[name="menu-avail-input"]:checked')?.value === 'true',
        dietaryPreference: document.querySelector('input[name="menu-diet"]:checked')?.value || 'veg',
        isSpicy: Boolean(document.getElementById('menu-spicy')?.checked),
        locationAvailability: document.querySelector('input[name="menu-location-avail"]:checked')?.value || 'both',
    };
    if (currentBase64Image) body.image = currentBase64Image;

    const submitBtn = e.target?.querySelector('button[type="submit"]') || null;
    try {
        if (id) {
            await apiCallWithProgress(`/menu/${id}`, 'PUT', body, { label: 'Updating Dish...', buttonEl: submitBtn });
            window.showAdminToast('Dish updated successfully!', 'success');
        } else {
            await apiCallWithProgress('/menu', 'POST', body, { label: 'Uploading New Dish...', buttonEl: submitBtn });
            window.showAdminToast('New dish added successfully!', 'success');
        }
        closeModal('menu-modal');
        loadMenu();
    } catch (err) {
        console.error(err);
        window.showAdminToast(err.message || 'Failed to save menu item', 'error');
    }
});

window.editMenu = async function(id) {
    if (!window.cachedMenuItems || window.cachedMenuItems.length === 0) {
        window.cachedMenuItems = await apiCall('/menu');
    }
    const item = window.cachedMenuItems.find(m => m._id === id);
    if (!item) return;

    document.getElementById('menu-modal-title').textContent = 'Edit Menu Item';
    document.getElementById('menu-id').value = item._id;
    document.getElementById('menu-name').value = item.name;
    document.getElementById('menu-category').value = item.category;
    updateMenuSubcategoryOptions(item.category);
    document.getElementById('menu-subcategory').value = item.subcategory || '';
    document.getElementById('menu-price').value = item.price;
    document.getElementById('menu-desc').value = item.description || '';
    document.getElementById('menu-variant').value = item.variant || '';
    document.getElementById('menu-variants-list').replaceChildren();
    (Array.isArray(item.variants) ? item.variants : []).forEach(variant => addMenuVariantRow(variant));
    const editableOptions = Array.isArray(item.options) && item.options.length
        ? item.options
        : window.getAdminOrderDishOptions(item);
    setMenuOptionsInEditor(editableOptions);
    
    const isAvail = item.isAvailable !== false;
    const availRadio = document.querySelector(`input[name="menu-avail-input"][value="${isAvail}"]`);
    if (availRadio) availRadio.checked = true;
    
    const locAvail = item.locationAvailability || 'both';
    const locRadio = document.querySelector(`input[name="menu-location-avail"][value="${locAvail}"]`);
    if (locRadio) locRadio.checked = true;
    
    const dietVal = item.dietaryPreference || (item.isVeg ? 'veg' : 'non-veg') || 'veg';
    const dietRadio = document.querySelector(`input[name="menu-diet"][value="${dietVal}"]`);
    if (dietRadio) dietRadio.checked = true;
    
    document.getElementById('menu-spicy').checked = item.isSpicy || false;
    
    if (item.image) {
        currentBase64Image = item.image;
        const previewDiv = document.getElementById('menu-image-preview');
        if (previewDiv) {
            previewDiv.innerHTML = `<img src="${item.image}" style="width:100%; height:100%; object-fit:contain;">`;
            previewDiv.style.display = 'block';
        }
        
        const lwPrev = document.getElementById('lw-preview-img');
        const lwPlace = document.getElementById('lw-preview-placeholder');
        if (lwPrev) {
            lwPrev.src = item.image;
            lwPrev.style.display = 'block';
        }
        if (lwPlace) lwPlace.style.display = 'none';
    } else {
        currentBase64Image = '';
        const previewDiv = document.getElementById('menu-image-preview');
        if (previewDiv) {
            previewDiv.innerHTML = '';
            previewDiv.style.display = 'none';
        }
        
        const lwPrev = document.getElementById('lw-preview-img');
        const lwPlace = document.getElementById('lw-preview-placeholder');
        if (lwPrev) lwPrev.style.display = 'none';
        if (lwPlace) lwPlace.style.display = 'flex';
    }
    
    window.updateLivePreview();
    window.openModal('menu-modal');
};

window.editMenuItem = window.editMenu;

window.deleteMenu = async function(id) {
    if (await showConfirm('Delete Menu Item', 'Are you sure you want to permanently delete this item?')) {
        await apiCall(`/menu/${id}`, 'DELETE');
        window.showAdminToast('Menu dish deleted successfully!', 'success');
        loadMenu();
    }
};

window.toggleMenuStock = async function(id, currentStatus) {
    const isAvail = !currentStatus;
    try {
        await apiCall(`/menu/${id}`, 'PUT', { isAvailable: isAvail });
        window.showAdminToast(isAvail ? 'Dish marked as In Stock!' : 'Dish marked as Out of Stock!', 'info');
        loadMenu();
    } catch(e) {
        window.showAdminToast('Failed to update dish status', 'error');
    }
};

window.editReel = function(id) {
    const reel = (adminReelsList || []).find(r => r._id === id);
    if (reel) {
        window.openReelModal(reel);
    }
};

window.deleteReel = async function(id) {
    if (!confirm('Are you sure you want to delete this reel video?')) return;
    try {
        const res = await fetch(`${API_URL}/reels/${id}`, {
            method: 'DELETE',
            headers: {
                'Content-Type': 'application/json',
                'x-admin-pin': authPin,
                'x-pin': authPin
            }
        });
        if (res.ok) {
            window.showAdminToast('Reel deleted successfully!', 'success');
            fetchReels();
        } else {
            window.showAdminToast('Failed to delete reel', 'error');
        }
    } catch(e) {
        window.showAdminToast('Error deleting reel', 'error');
    }
};

window.renderAnalyticsData = function() {
    const menus = window.cachedMenuItems || [];
    
    // Total dishes
    const totalDishesEl = document.getElementById('analytics-total-dishes');
    if (totalDishesEl) totalDishesEl.textContent = menus.length;
    
    // Average price
    const avgPriceEl = document.getElementById('analytics-avg-price');
    if (avgPriceEl) {
        const prices = menus.map(m => Number(m.price) || 0).filter(p => p > 0);
        const avg = prices.length ? Math.round(prices.reduce((a, b) => a + b, 0) / prices.length) : 0;
        avgPriceEl.textContent = `₹${avg}`;
    }
    
    // Veg vs Non-Veg
    const vegCount = menus.filter(m => m.dietaryPreference === 'veg' || (!m.dietaryPreference && !m.diet && !m.isNonVeg)).length;
    const nonVegCount = menus.length - vegCount;
    const vegPct = menus.length ? Math.round((vegCount / menus.length) * 100) : 0;
    const nonVegPct = 100 - vegPct;
    
    const vegEl = document.getElementById('analytics-veg-dishes');
    const vegPctEl = document.getElementById('analytics-veg-pct');
    if (vegEl) vegEl.textContent = `${vegCount} Items`;
    if (vegPctEl) vegPctEl.textContent = `${vegPct}% of Menu Catalog`;
    
    const nonVegEl = document.getElementById('analytics-nonveg-dishes');
    const nonVegPctEl = document.getElementById('analytics-nonveg-pct');
    if (nonVegEl) nonVegEl.textContent = `${nonVegCount} Items`;
    if (nonVegPctEl) nonVegPctEl.textContent = `${nonVegPct}% of Menu Catalog`;
    
    // Categories Distribution Bars
    const catBarsContainer = document.getElementById('analytics-categories-bars');
    if (catBarsContainer) {
        const counts = {};
        menus.forEach(m => {
            const cat = m.category || 'General Menu';
            counts[cat] = (counts[cat] || 0) + 1;
        });
        const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
        const maxVal = sorted[0] ? sorted[0][1] : 1;
        
        const colors = ['#f04e23', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#06b6d4'];
        catBarsContainer.innerHTML = sorted.slice(0, 6).map(([cat, count], idx) => {
            const pct = Math.round((count / menus.length) * 100);
            const color = colors[idx % colors.length];
            return `
                <div>
                    <div style="display:flex; justify-content:space-between; font-size:12px; margin-bottom:5px;">
                        <span style="color:#fff; font-weight:600;">${cat}</span>
                        <strong style="color:${color};">${count} dishes (${pct}%)</strong>
                    </div>
                    <div style="width:100%; height:8px; background:var(--bg-card-inner); border-radius:4px; overflow:hidden;">
                        <div style="width:${(count / maxVal) * 100}%; height:100%; background:${color}; border-radius:4px;"></div>
                    </div>
                </div>
            `;
        }).join('');
    }
    
    // Location Breakdown
    const locContainer = document.getElementById('analytics-location-breakdown');
    if (locContainer) {
        const cloudCount = menus.filter(m => m.locationAvailability === 'cloud_only').length;
        const outletCount = menus.filter(m => m.locationAvailability === 'outlet_only').length;
        const bothCount = menus.filter(m => m.locationAvailability === 'both' || !m.locationAvailability).length;
        locContainer.innerHTML = `
            <div style="display:flex; justify-content:space-between; font-size:12px; color:var(--text-muted);">
                <span>☁️ Cloud Kitchen Only:</span> <strong style="color:#fff;">${cloudCount} items</strong>
            </div>
            <div style="display:flex; justify-content:space-between; font-size:12px; color:var(--text-muted);">
                <span>🏪 Dine-in Outlet Only:</span> <strong style="color:#fff;">${outletCount} items</strong>
            </div>
            <div style="display:flex; justify-content:space-between; font-size:12px; color:var(--text-muted);">
                <span>🌐 Both Locations:</span> <strong style="color:#4ade80;">${bothCount} items</strong>
            </div>
        `;
    }
    
    // Price Brackets
    const priceContainer = document.getElementById('analytics-price-brackets');
    if (priceContainer) {
        const under100 = menus.filter(m => (m.price || 0) < 100).length;
        const p100to200 = menus.filter(m => (m.price || 0) >= 100 && (m.price || 0) <= 200).length;
        const above200 = menus.filter(m => (m.price || 0) > 200).length;
        priceContainer.innerHTML = `
            <div style="display:flex; justify-content:space-between; font-size:12px; color:var(--text-muted);">
                <span>Pocket Friendly (&lt; ₹100):</span> <strong style="color:#fff;">${under100} dishes</strong>
            </div>
            <div style="display:flex; justify-content:space-between; font-size:12px; color:var(--text-muted);">
                <span>Mid Range (₹100 – ₹200):</span> <strong style="color:#fff;">${p100to200} dishes</strong>
            </div>
            <div style="display:flex; justify-content:space-between; font-size:12px; color:var(--text-muted);">
                <span>Premium Platters (&gt; ₹200):</span> <strong style="color:#f59e0b;">${above200} dishes</strong>
            </div>
        `;
    }
};

// =======================
// CATEGORIES LOGIC
// =======================
window.cachedCategories = [];

async function loadCategories() {
    try {
        const items = await apiCall('/categories');
        window.cachedCategories = items;
        try {
            localStorage.setItem('lw_admin_cat_cache', JSON.stringify(items || []));
        } catch(e) {}
        if (typeof renderDynamicDashboard === 'function') renderDynamicDashboard();
        
        // Populate List in Modal
        const listContainer = document.getElementById('categories-list-container');
        if (listContainer) {
            listContainer.innerHTML = '';
            if (items.length === 0) {
                listContainer.innerHTML = '<div style="color:#6b7280; font-size:12px; font-style:italic;">No categories found.</div>';
            } else {
                items.forEach(item => {
                    const row = document.createElement('div');
                    row.style.display = 'flex';
                    row.style.alignItems = 'center';
                    row.style.justifyContent = 'space-between';
                    row.style.flexWrap = 'wrap';
                    row.style.gap = '10px';
                    row.style.background = '#1a1c23';
                    row.style.border = '1px solid #2e3140';
                    row.style.borderRadius = '8px';
                    row.style.padding = '10px 14px';
                    
                    let locBadge = '🌐 Both';
                    let locColor = '#F5A800';
                    if (item.locationAvailability === 'cloud_only') { locBadge = '☁️ Cloud'; locColor = '#60a5fa'; }
                    else if (item.locationAvailability === 'outlet_only') { locBadge = '🏪 Outlet'; locColor = '#34d399'; }

                    row.innerHTML = `
                        <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap; flex:1; min-width:0;">
                            <span style="color:#9ca3af; font-size:12px; font-weight:800; background:#12141b; padding:4px 8px; border-radius:6px; border:1px solid #252830;">#${item.displayOrder}</span>
                            <strong style="color:#fff; font-size:14px; word-break:break-word;">${item.parentId ? '↳ ' : ''}${item.parentId ? (items.find(parent => parent._id === item.parentId)?.name || '') + ' / ' : ''}${item.name}</strong>
                            <span style="font-size:10px; font-weight:800; text-transform:uppercase; color:${locColor}; background:rgba(255,255,255,0.05); padding:2px 6px; border-radius:4px;">${locBadge}</span>
                        </div>
                        <div style="display:flex; align-items:center; gap:8px; flex-shrink:0;">
                            <label class="switch" style="transform: scale(0.7); margin: 0;" title="Toggle Stock for Entire Category">
                                <input type="checkbox" onchange="toggleCategoryStock('${item._id}', this.checked)" ${item.isAvailable !== false ? 'checked' : ''}>
                                <span class="slider round"></span>
                            </label>
                            <button onclick="editCategory('${item._id}')" style="background:rgba(255,255,255,0.05); color:#e5e7eb; border:1px solid #2e3140; padding:6px 12px; border-radius:6px; font-size:11px; font-weight:700; cursor:pointer;">EDIT</button>
                            <button onclick="deleteCategory('${item._id}')" style="background:rgba(239,68,68,0.1); color:#ef4444; border:1px solid rgba(239,68,68,0.2); padding:6px 12px; border-radius:6px; font-size:11px; font-weight:700; cursor:pointer;">DEL</button>
                        </div>
                    `;
                    listContainer.appendChild(row);
                });
            }
        }

        // Populate Dropdown in Menu Form
        const select = document.getElementById('menu-category');
        if (select) {
            const currentVal = select.value;
            select.innerHTML = '<option value="">-- Select Category --</option>';
            items.filter(cat => !cat.parentId).forEach(cat => {
                const opt = document.createElement('option');
                opt.value = cat.name;
                opt.textContent = cat.name;
                select.appendChild(opt);
            });
            if (currentVal) select.value = currentVal;
            updateMenuSubcategoryOptions(select.value);
        }

        const parentSelect = document.getElementById('category-parent-id');
        if (parentSelect) {
            const currentParent = parentSelect.value;
            parentSelect.innerHTML = '<option value="">-- Top-level category --</option>';
            items.filter(cat => !cat.parentId).forEach(cat => {
                const option = document.createElement('option');
                option.value = cat._id;
                option.textContent = cat.name;
                parentSelect.appendChild(option);
            });
            if (items.some(cat => cat._id === currentParent && !cat.parentId)) parentSelect.value = currentParent;
        }

    } catch (e) { console.error(e); }
}

function updateMenuSubcategoryOptions(categoryName, selectedSubcategory = '') {
    const select = document.getElementById('menu-subcategory');
    if (!select) return;
    select.innerHTML = '<option value="">-- No subcategory --</option>';
    (window.cachedCategories || [])
        .filter(category => {
            if (!category.parentId) return false;
            const parent = window.cachedCategories.find(item => item._id === category.parentId);
            return parent?.name === categoryName;
        })
        .sort((a, b) => Number(a.displayOrder || 0) - Number(b.displayOrder || 0))
        .forEach(category => {
            const option = document.createElement('option');
            option.value = category.name;
            option.textContent = category.name;
            select.appendChild(option);
        });
    select.value = selectedSubcategory;
}

document.getElementById('menu-category')?.addEventListener('change', event => {
    updateMenuSubcategoryOptions(event.target.value);
});

document.getElementById('category-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('category-id').value;
    const body = {
        name: document.getElementById('category-name').value,
        displayOrder: document.getElementById('category-order').value || 0,
        locationAvailability: document.getElementById('category-location').value || 'both',
        parentId: document.getElementById('category-parent-id').value || ''
    };

    const submitBtn = e.target?.querySelector('button[type="submit"]') || null;
    try {
        if (id) {
            await apiCallWithProgress(`/categories/${id}`, 'PUT', body, { label: 'Updating Category...', buttonEl: submitBtn });
            window.showAdminToast('Category updated!', 'success');
        } else {
            await apiCallWithProgress('/categories', 'POST', body, { label: 'Saving Category...', buttonEl: submitBtn });
            window.showAdminToast('Category added!', 'success');
        }
    } catch (err) {
        console.error(err);
        window.showAdminToast(err.message || 'Failed to save category', 'error');
        return;
    }
    
    // Reset Form
    document.getElementById('category-id').value = '';
    document.getElementById('category-name').value = '';
    document.getElementById('category-order').value = '1';
    document.getElementById('category-location').value = 'both';
    document.getElementById('category-parent-id').value = '';
    document.querySelector('#category-form button[type="submit"]').textContent = 'ADD';

    // Reload list without closing modal
    loadCategories();
    // Re-render menu to update filter logic
    if (typeof updateCategoryFilterOptions === 'function') {
        updateCategoryFilterOptions();
    }
});

async function editCategory(id) {
    const items = window.cachedCategories || [];
    const item = items.find(i => i._id === id);
    if (!item) return;

    document.getElementById('category-id').value = item._id;
    document.getElementById('category-name').value = item.name;
    document.getElementById('category-order').value = item.displayOrder;
    document.getElementById('category-location').value = item.locationAvailability || 'both';
    document.getElementById('category-parent-id').value = item.parentId || '';
    document.querySelector('#category-form button[type="submit"]').textContent = 'UPDATE';
}

async function deleteCategory(id) {
    if (await showConfirm('Delete Category', 'Are you sure? Menu items under this category might lose their grouping.')) {
        await apiCall(`/categories/${id}`, 'DELETE');
        loadCategories();
    }
}

async function toggleCategoryStock(id, isAvailable) {
    try {
        await apiCall(`/categories/${id}/toggle-stock`, 'PUT', { isAvailable });
        loadCategories();
        loadMenu(); // Refresh the main menu grid to reflect item-level stock changes
        showToast(`Category marked ${isAvailable ? 'In Stock' : 'Out of Stock'}`, 'success');
    } catch (err) {
        console.error(err);
        showToast('Failed to toggle category stock', 'error');
        loadCategories(); // Revert toggle state
    }
}

// =======================
// ANNOUNCEMENTS LOGIC
// =======================
let currentAnnouncementImage = '';

// Compress image to WebP before uploading (reduces ~2MB to ~150KB)
function compressImage(file, maxWidth = 1200, quality = 0.72) {
    return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = (e) => {
            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement('canvas');
                let width = img.width;
                let height = img.height;

                if (width > maxWidth) {
                    height = Math.round((height * maxWidth) / width);
                    width = maxWidth;
                }

                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);

                // Convert to WebP with compression
                const compressed = canvas.toDataURL('image/webp', quality);
                resolve(compressed);
            };
            img.src = e.target.result;
        };
        reader.readAsDataURL(file);
    });
}

document.getElementById('announcement-image').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (file) {
        const previewDiv = document.getElementById('announcement-image-preview');
        previewDiv.innerHTML = `<div style="display:flex;align-items:center;justify-content:center;height:100%;color:#9ca3af;font-size:12px;">Compressing...</div>`;
        previewDiv.style.display = 'block';
        document.getElementById('announcement-image-placeholder').style.display = 'none';

        try {
            window.showUploadProgress(25, 'Compressing banner image...');
            const compressed = await compressImage(file);
            currentAnnouncementImage = compressed;
            previewDiv.innerHTML = `<img src="${currentAnnouncementImage}" style="width:100%; height:100%; object-fit:cover;">`;
            window.showUploadProgress(100, 'Banner compressed & ready');
            window.hideUploadProgress(700);

            // Show size info
            const originalKB = Math.round(file.size / 1024);
            const compressedKB = Math.round((compressed.length * 0.75) / 1024);
            console.log(`Image compressed: ${originalKB}KB → ~${compressedKB}KB`);
        } catch(err) {
            const reader = new FileReader();
            reader.onload = (e) => {
                currentAnnouncementImage = e.target.result;
                previewDiv.innerHTML = `<img src="${currentAnnouncementImage}" style="width:100%; height:100%; object-fit:cover;">`;
            };
            reader.readAsDataURL(file);
        }
    }
});

let draggedAnnouncementIndex = null;

async function persistAnnouncementOrder() {
    const list = window.cachedAnnouncements || [];
    const orderedIds = list.map(a => String(a._id || a.id || '')).filter(Boolean);
    if (orderedIds.length === 0) return;
    try {
        const res = await apiCall('/announcements/reorder', 'PUT', { orderedIds });
        if (res && res.success) {
            window.showAdminToast('✅ Banner order saved & synced to website!', 'success');
            if (typeof renderDynamicDashboard === 'function') renderDynamicDashboard();
        } else {
            throw new Error((res && res.error) || 'Failed to save banner order');
        }
    } catch (err) {
        window.showAdminToast(err.message || 'Could not save banner order', 'error');
        loadAnnouncements();
    }
}

window.moveAnnouncement = function(id, delta) {
    const list = window.cachedAnnouncements || [];
    const fromIdx = list.findIndex(a => String(a._id || a.id) === String(id));
    if (fromIdx === -1) return;
    const toIdx = fromIdx + delta;
    if (toIdx < 0 || toIdx >= list.length) return;
    const [moved] = list.splice(fromIdx, 1);
    list.splice(toIdx, 0, moved);
    window.renderAnnouncements(document.getElementById('global-search-input')?.value || '');
    persistAnnouncementOrder();
};

window.renderAnnouncements = function(filterQuery = '') {
    const container = document.getElementById('announcements-list-container');
    if (!container) return;
    let items = window.cachedAnnouncements || [];
    const q = (filterQuery || '').toLowerCase().trim();
    if (q) {
        items = items.filter(a => (a.title && a.title.toLowerCase().includes(q)) || (a.content && a.content.toLowerCase().includes(q)));
    }
    if (items.length === 0) {
        container.innerHTML = `<div style="color:#6b7280; text-align:center; padding:20px;">No announcements found${q ? ` matching "${q}"` : ''}.</div>`;
        return;
    }
    const canReorder = !q && items.length > 1;
    container.innerHTML = '';
    items.forEach((item, index) => {
        const itemId = String(item._id || item.id);
        const row = document.createElement('div');
        row.className = 'announcement-row-card';
        row.draggable = canReorder;
        row.dataset.annIndex = String(index);

        if (canReorder) {
            row.addEventListener('dragstart', (e) => {
                draggedAnnouncementIndex = index;
                row.style.opacity = '0.55';
                if (e.dataTransfer) {
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', String(index));
                }
            });
            row.addEventListener('dragend', () => {
                draggedAnnouncementIndex = null;
                row.style.opacity = '1';
                container.querySelectorAll('[data-ann-index]').forEach(el => {
                    el.style.borderColor = '#2e3140';
                });
            });
            row.addEventListener('dragover', (e) => {
                e.preventDefault();
                if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
                row.style.borderColor = '#f97316';
            });
            row.addEventListener('dragleave', () => {
                row.style.borderColor = '#2e3140';
            });
            row.addEventListener('drop', (e) => {
                e.preventDefault();
                row.style.borderColor = '#2e3140';
                const targetIdx = index;
                const fromIdx = draggedAnnouncementIndex !== null
                    ? draggedAnnouncementIndex
                    : Number(e.dataTransfer?.getData('text/plain'));
                if (!Number.isInteger(fromIdx) || fromIdx === targetIdx || fromIdx < 0 || fromIdx >= items.length) return;
                const list = window.cachedAnnouncements || [];
                const [moved] = list.splice(fromIdx, 1);
                list.splice(targetIdx, 0, moved);
                window.renderAnnouncements(document.getElementById('global-search-input')?.value || '');
                persistAnnouncementOrder();
            });
        }

        const isActive = item.isAvailable !== false && item.isActive !== false;
        let expiryText = 'NO EXPIRY';
        if (item.expiry) {
            expiryText = new Date(item.expiry).toLocaleDateString('en-GB');
        }
        const isFirst = index === 0;
        const isLast = index === items.length - 1;

        row.innerHTML = `
            <div class="ann-row-main">
                <div class="ann-drag-handle" title="${canReorder ? 'Drag to reorder' : ''}" style="color:${canReorder ? '#94a3b8' : '#4b5563'}; cursor:${canReorder ? 'grab' : 'default'};">≡</div>
                <div class="ann-thumb-box">
                    ${item.image ? `<img src="${item.image}" style="width:100%; height:100%; object-fit:cover;">` : `<div style="width:100%; height:100%; display:flex; align-items:center; justify-content:center; color:#4b5563; font-size:10px;">NO IMAGE</div>`}
                </div>
                <div class="ann-meta-box">
                    <h4 class="ann-meta-title">${item.title || '(No title)'}</h4>
                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                        <span style="background:${isActive ? 'rgba(34,197,94,0.1)' : 'rgba(239,68,68,0.1)'}; color:${isActive ? '#22c55e' : '#ef4444'}; padding:2px 8px; border-radius:6px; font-size:10px; font-weight:800; text-transform:uppercase;">${isActive ? 'Live' : 'Hidden'}</span>
                        <span style="color:#6b7280; font-size:10px; font-weight:800; text-transform:uppercase; letter-spacing:1px;">ENDS: ${expiryText}</span>
                        <span style="color:#f59e0b; font-size:10px; font-weight:800;">#${index + 1}${index === 0 ? ' (First)' : ''}</span>
                    </div>
                </div>
            </div>
            <div class="ann-row-actions">
                ${!q && items.length > 1 ? `
                    <button type="button" title="Move Up" onclick="window.moveAnnouncement('${itemId}', -1)" ${isFirst ? 'disabled' : ''} style="padding:8px 10px; background:rgba(255,255,255,0.05); border:1px solid #2e3140; color:${isFirst ? '#4b5563' : '#f8fafc'}; border-radius:8px; font-size:12px; font-weight:900; cursor:${isFirst ? 'not-allowed' : 'pointer'};">↑</button>
                    <button type="button" title="Move Down" onclick="window.moveAnnouncement('${itemId}', 1)" ${isLast ? 'disabled' : ''} style="padding:8px 10px; background:rgba(255,255,255,0.05); border:1px solid #2e3140; color:${isLast ? '#4b5563' : '#f8fafc'}; border-radius:8px; font-size:12px; font-weight:900; cursor:${isLast ? 'not-allowed' : 'pointer'};">↓</button>
                ` : ''}
                <button type="button" onclick="window.toggleAnnouncement('${itemId}', ${isActive})" style="padding:8px 14px; background:${isActive ? 'rgba(255,255,255,0.05)' : 'rgba(34,197,94,0.15)'}; border:1px solid ${isActive ? '#2e3140' : '#22c55e'}; color:${isActive ? '#e5e7eb' : '#4ade80'}; border-radius:8px; font-size:11px; font-weight:800; text-transform:uppercase; letter-spacing:1px; cursor:pointer; transition:all 0.15s;">${isActive ? 'HIDE' : 'SHOW'}</button>
                <button type="button" onclick="window.deleteAnnouncement('${itemId}')" style="padding:8px 14px; background:rgba(239,68,68,0.1); border:1px solid rgba(239,68,68,0.2); color:#ef4444; border-radius:8px; font-size:11px; font-weight:800; text-transform:uppercase; letter-spacing:1px; cursor:pointer; transition:all 0.15s;">DELETE</button>
            </div>
        `;
        container.appendChild(row);
    });
};

async function loadAnnouncements() {
    try {
        const items = await apiCall('/announcements');
        window.cachedAnnouncements = items || [];
        if (typeof renderDynamicDashboard === 'function') renderDynamicDashboard();
        window.renderAnnouncements(document.getElementById('global-search-input')?.value || '');
    } catch (e) { console.error(e); }
}

document.getElementById('announcement-inline-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = document.getElementById('announcement-title')?.value?.trim() || '';
    const linkEl = document.getElementById('announcement-link');
    const link = linkEl?.value?.trim() || '';
    const expiry = document.getElementById('announcement-expiry')?.value || '';

    if (!title && !currentAnnouncementImage) {
        window.showAdminToast('Please provide a title or image for the announcement', 'error');
        return;
    }

    const payload = {
        title,
        link,
        image: currentAnnouncementImage,
        expiry: expiry || null,
        isAvailable: true,
        isActive: true
    };

    const submitBtn = e.target?.querySelector('button[type="submit"]') || null;
    try {
        await apiCallWithProgress('/announcements', 'POST', payload, { label: 'Uploading Banner...', buttonEl: submitBtn });
        window.showAdminToast('Announcement published successfully!', 'success');
        
        // Reset form
        const titleEl = document.getElementById('announcement-title');
        if (titleEl) titleEl.value = '';
        if (linkEl) linkEl.value = '';
        const expiryEl = document.getElementById('announcement-expiry');
        if (expiryEl) expiryEl.value = '';
        currentAnnouncementImage = '';
        const previewEl = document.getElementById('announcement-image-preview');
        if (previewEl) previewEl.style.display = 'none';
        const placeholderEl = document.getElementById('announcement-image-placeholder');
        if (placeholderEl) placeholderEl.style.display = 'block';
        const fileEl = document.getElementById('announcement-image');
        if (fileEl) fileEl.value = '';

        loadAnnouncements();
    } catch (err) {
        console.error(err);
        window.showAdminToast(err.message || 'Failed to save announcement', 'error');
    }
});

window.toggleAnnouncement = async function(id, currentStatus) {
    try {
        const newStatus = !currentStatus;
        await apiCall(`/announcements/${id}`, 'PUT', { isAvailable: newStatus, isActive: newStatus });
        await loadAnnouncements();
        window.showAdminToast(`Announcement ${newStatus ? 'is now LIVE' : 'is now HIDDEN'}`, newStatus ? 'success' : 'info');
    } catch (err) {
        console.error(err);
        window.showAdminToast('Failed to update announcement status', 'error');
    }
};

window.deleteAnnouncement = async function(id) {
    if (await showConfirm('Delete Announcement', 'Are you sure you want to permanently delete this announcement?')) {
        await apiCall(`/announcements/${id}`, 'DELETE');
        await loadAnnouncements();
        window.showAdminToast('Announcement deleted', 'success');
    }
};

// =======================
// CUSTOMER REVIEWS CONTROLLER (Love from Customers)
// =======================
let draggedCustomerReviewIndex = null;

function escapeAdminReviewHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

async function persistCustomerReviewOrder(orderedIds) {
    try {
        await apiCall('/reviews/reorder', 'PUT', { orderedIds });
        window.showAdminToast('Review display order updated!', 'success');
    } catch (err) {
        console.error('Review reorder error:', err);
        window.showAdminToast('Failed to save review order', 'error');
        loadCustomerReviews();
    }
}

window.moveCustomerReview = async function(index, delta) {
    const list = window.cachedCustomerReviews || [];
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    const moved = list.splice(index, 1)[0];
    list.splice(targetIdx, 0, moved);
    renderCustomerReviews();
    await persistCustomerReviewOrder(list.map(r => r._id));
};

function renderCustomerReviews() {
    const container = document.getElementById('reviews-list-container');
    const countEl = document.getElementById('reviews-total-count');
    const reviews = window.cachedCustomerReviews || [];
    if (countEl) countEl.textContent = String(reviews.length);
    if (!container) return;

    if (reviews.length === 0) {
        container.innerHTML = '<div style="padding:32px; text-align:center; color:var(--text-muted); border:1px dashed var(--border-color); border-radius:10px;">No customer reviews yet. Add your first review above!</div>';
        return;
    }

    container.innerHTML = reviews.map((rev, idx) => {
        const isLive = rev.isActive !== false;
        const stars = '★'.repeat(Math.min(5, Math.max(1, Number(rev.rating) || 5)));
        const safeName = escapeAdminReviewHtml(rev.customerName);
        const safeTag = escapeAdminReviewHtml(rev.dishTag);
        const safeText = escapeAdminReviewHtml(rev.reviewText);

        return `
        <div class="review-cms-card" data-review-index="${idx}" draggable="true" style="display:flex; align-items:flex-start; gap:14px; padding:16px; background:rgba(255,255,255,0.03); border:1px solid ${isLive ? 'rgba(245, 158, 11, 0.28)' : 'var(--border-color)'}; border-radius:12px; opacity:${isLive ? '1' : '0.62'};">
            <div style="display:flex; flex-direction:column; align-items:center; gap:6px; flex-shrink:0; padding-top:2px;">
                <span title="Drag to reorder" style="cursor:grab; font-size:18px; color:var(--text-muted); user-select:none; padding:2px 6px;">≡</span>
                <div style="display:flex; flex-direction:column; gap:4px;">
                    <button type="button" class="btn btn-secondary" style="padding:2px 7px; font-size:11px; line-height:1.2;" onclick="moveCustomerReview(${idx}, -1)" ${idx === 0 ? 'disabled' : ''} title="Move Up">↑</button>
                    <button type="button" class="btn btn-secondary" style="padding:2px 7px; font-size:11px; line-height:1.2;" onclick="moveCustomerReview(${idx}, 1)" ${idx === reviews.length - 1 ? 'disabled' : ''} title="Move Down">↓</button>
                </div>
            </div>
            <div style="flex:1; min-width:0;">
                <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; margin-bottom:6px;">
                    <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
                        <strong style="color:#fff; font-size:15px;">${safeName}</strong>
                        <span style="color:#f59e0b; font-size:13px; letter-spacing:1px;">${stars}</span>
                        ${safeTag ? `<span style="font-size:11.5px; color:#fbbf24; background:rgba(245,158,11,0.12); border:1px solid rgba(245,158,11,0.28); padding:2px 9px; border-radius:999px;">${safeTag}</span>` : ''}
                    </div>
                    <span class="badge ${isLive ? 'badge-success' : 'badge-warning'}">${isLive ? 'LIVE' : 'HIDDEN'}</span>
                </div>
                <p style="margin:0 0 12px 0; font-size:13.5px; line-height:1.55; color:rgba(255,255,255,0.86); white-space:pre-line;">"${safeText}"</p>
                <div style="display:flex; gap:8px; flex-wrap:wrap;">
                    <button type="button" class="btn btn-secondary" style="padding:5px 12px; font-size:12px;" onclick="editCustomerReview('${rev._id}')">✏️ Edit</button>
                    <button type="button" class="btn btn-secondary" style="padding:5px 12px; font-size:12px;" onclick="toggleCustomerReview('${rev._id}', ${isLive})">${isLive ? '👁️ Hide' : '🚀 Go Live'}</button>
                    <button type="button" class="btn btn-danger" style="padding:5px 12px; font-size:12px;" onclick="deleteCustomerReview('${rev._id}')">🗑️ Delete</button>
                </div>
            </div>
        </div>`;
    }).join('');

    container.querySelectorAll('.review-cms-card').forEach(card => {
        card.addEventListener('dragstart', (e) => {
            draggedCustomerReviewIndex = Number(card.dataset.reviewIndex);
            card.style.opacity = '0.45';
            if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
        });
        card.addEventListener('dragend', () => {
            card.style.opacity = '';
            draggedCustomerReviewIndex = null;
        });
        card.addEventListener('dragover', (e) => {
            e.preventDefault();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        });
        card.addEventListener('drop', async (e) => {
            e.preventDefault();
            const targetIdx = Number(card.dataset.reviewIndex);
            if (draggedCustomerReviewIndex === null || draggedCustomerReviewIndex === targetIdx) return;
            const list = window.cachedCustomerReviews || [];
            const moved = list.splice(draggedCustomerReviewIndex, 1)[0];
            list.splice(targetIdx, 0, moved);
            draggedCustomerReviewIndex = null;
            renderCustomerReviews();
            await persistCustomerReviewOrder(list.map(r => r._id));
        });
    });
}

async function loadCustomerReviews() {
    try {
        const res = await fetch(`${API_URL}/reviews`, { cache: 'no-store' });
        const data = await res.json();
        window.cachedCustomerReviews = Array.isArray(data) ? data : [];
        renderCustomerReviews();
    } catch (err) {
        console.error('Failed to load customer reviews:', err);
    }
}

window.editCustomerReview = function(id) {
    const rev = (window.cachedCustomerReviews || []).find(r => r._id === id);
    if (!rev) return;
    document.getElementById('review-edit-id').value = rev._id;
    document.getElementById('review-customer-name').value = rev.customerName || '';
    document.getElementById('review-rating').value = String(rev.rating || 5);
    document.getElementById('review-dish-tag').value = rev.dishTag || '';
    document.getElementById('review-text').value = rev.reviewText || '';
    const heading = document.getElementById('review-form-heading');
    if (heading) heading.innerHTML = '<span>✏️</span> Edit Customer Review';
    const submitBtn = document.getElementById('review-submit-btn');
    if (submitBtn) submitBtn.textContent = '💾 Save Changes';
    const cancelBtn = document.getElementById('review-cancel-edit-btn');
    if (cancelBtn) cancelBtn.classList.remove('hidden');
    document.getElementById('review-inline-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
};

window.resetCustomerReviewForm = function() {
    document.getElementById('review-edit-id').value = '';
    document.getElementById('review-inline-form')?.reset();
    const ratingEl = document.getElementById('review-rating');
    if (ratingEl) ratingEl.value = '5';
    const heading = document.getElementById('review-form-heading');
    if (heading) heading.innerHTML = '<span>⭐</span> Add Customer Review';
    const submitBtn = document.getElementById('review-submit-btn');
    if (submitBtn) submitBtn.textContent = '⭐ Publish Review';
    const cancelBtn = document.getElementById('review-cancel-edit-btn');
    if (cancelBtn) cancelBtn.classList.add('hidden');
};

document.getElementById('review-inline-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const editId = document.getElementById('review-edit-id').value.trim();
    const customerName = document.getElementById('review-customer-name').value.trim();
    const rating = parseInt(document.getElementById('review-rating').value, 10) || 5;
    const dishTag = document.getElementById('review-dish-tag').value.trim();
    const reviewText = document.getElementById('review-text').value.trim();

    if (!customerName || !reviewText) {
        window.showAdminToast('Please enter both customer name and review text.', 'warning');
        return;
    }

    try {
        if (editId) {
            await apiCall(`/reviews/${editId}`, 'PUT', { customerName, rating, dishTag, reviewText });
            window.showAdminToast('Customer review updated!', 'success');
        } else {
            await apiCall('/reviews', 'POST', { customerName, rating, dishTag, reviewText, isActive: true });
            window.showAdminToast('Customer review published!', 'success');
        }
        window.resetCustomerReviewForm();
        await loadCustomerReviews();
    } catch (err) {
        console.error(err);
        window.showAdminToast(err.message || 'Failed to save customer review', 'error');
    }
});

window.toggleCustomerReview = async function(id, currentStatus) {
    try {
        const newStatus = !currentStatus;
        await apiCall(`/reviews/${id}`, 'PUT', { isActive: newStatus });
        await loadCustomerReviews();
        window.showAdminToast(`Review ${newStatus ? 'is now LIVE on website' : 'is now HIDDEN'}`, newStatus ? 'success' : 'info');
    } catch (err) {
        console.error(err);
        window.showAdminToast('Failed to update review visibility', 'error');
    }
};

window.deleteCustomerReview = async function(id) {
    if (await showConfirm('Delete Customer Review', 'Are you sure you want to delete this customer review?')) {
        try {
            await apiCall(`/reviews/${id}`, 'DELETE');
            await loadCustomerReviews();
            window.showAdminToast('Customer review deleted', 'success');
        } catch (err) {
            console.error(err);
            window.showAdminToast('Failed to delete customer review', 'error');
        }
    }
};

window.adminFestiveTiers = [];

window.updateFestiveOfferBadge = function() {
    const chk = document.getElementById('festive-offer-active');
    const badge = document.getElementById('festive-offer-status-badge');
    if (!chk || !badge) return;
    if (chk.checked) {
        badge.textContent = '🟢 LIVE';
        badge.style.color = '#4ade80';
    } else {
        badge.textContent = '⏸️ PAUSED';
        badge.style.color = '#f87171';
    }
};

window.renderFestiveTierRows = function() {
    const listEl = document.getElementById('festive-offer-tiers-list');
    if (!listEl) return;
    if (!Array.isArray(window.adminFestiveTiers) || window.adminFestiveTiers.length === 0) {
        listEl.innerHTML = '<div style="color:var(--text-muted); font-size:12.5px; padding:12px; text-align:center; border:1px dashed var(--border-card); border-radius:10px;">No free-gift slabs configured. Click "Add Gift Slab" to create one.</div>';
        return;
    }

    listEl.innerHTML = window.adminFestiveTiers.map((tier, idx) => `
        <div class="festive-tier-row" style="display:grid; grid-template-columns: 70px minmax(110px, 140px) 1fr auto; gap:12px; align-items:center; background:#141720; border:1px solid #2a2e3d; border-radius:12px; padding:10px 12px;">
            <div style="position:relative; width:64px; height:64px; border-radius:10px; overflow:hidden; background:#0d0f15; border:1px solid #2e3446; cursor:pointer;" title="Click to upload gift photo" onclick="document.getElementById('festive-tier-file-${idx}').click()">
                ${tier.image ? `<img src="${tier.image}" alt="" style="width:100%; height:100%; object-fit:cover;">` : `<div style="width:100%; height:100%; display:flex; align-items:center; justify-content:center; font-size:22px;">🎁</div>`}
                <div style="position:absolute; bottom:0; left:0; right:0; background:rgba(0,0,0,0.72); color:#fbbf24; font-size:9px; font-weight:800; text-align:center; padding:2px;">PHOTO</div>
                <input type="file" id="festive-tier-file-${idx}" accept="image/*" style="display:none;" onchange="window.handleFestiveTierImageChange(${idx}, this)">
            </div>
            <div>
                <label style="display:block; font-size:10.5px; color:#94a3b8; font-weight:700; margin-bottom:4px;">Min Order (₹)</label>
                <input type="number" min="1" class="form-control" value="${Number(tier.minAmount) || ''}" placeholder="250" onchange="window.adminFestiveTiers[${idx}].minAmount = Number(this.value) || 0" style="font-weight:800; padding:8px 10px;">
            </div>
            <div class="festive-tier-name">
                <label style="display:block; font-size:10.5px; color:#94a3b8; font-weight:700; margin-bottom:4px;">Free Gift Name</label>
                <input type="text" class="form-control" value="${String(tier.giftName || '').replace(/"/g, '&quot;')}" placeholder="e.g. Muffins" oninput="window.adminFestiveTiers[${idx}].giftName = this.value" style="font-weight:700; padding:8px 10px;">
            </div>
            <button type="button" onclick="window.removeFestiveTierRow(${idx})" title="Delete slab" style="background:rgba(239,68,68,0.12); border:1px solid rgba(239,68,68,0.3); color:#f87171; border-radius:8px; padding:8px 10px; font-weight:800; cursor:pointer; align-self:end;">✕</button>
        </div>
    `).join('');
};

window.handleFestiveTierImageChange = async function(idx, inputEl) {
    const file = inputEl && inputEl.files && inputEl.files[0];
    if (!file || !window.adminFestiveTiers[idx]) return;
    try {
        window.showUploadProgress(25, 'Compressing gift image...');
        const compressed = await window.compressImageToWebP(file, 640, 0.82);
        window.adminFestiveTiers[idx].image = compressed;
        window.showUploadProgress(100, 'Photo ready! Click Save');
        window.hideUploadProgress(700);
        window.renderFestiveTierRows();
    } catch (e) {
        window.hideUploadProgress(300);
        window.showAdminToast('Failed to process gift image', 'error');
    }
};

window.addFestiveTierRow = function() {
    window.adminFestiveTiers = Array.isArray(window.adminFestiveTiers) ? window.adminFestiveTiers : [];
    window.adminFestiveTiers.push({ minAmount: 500, giftName: '', image: '' });
    window.renderFestiveTierRows();
};

window.removeFestiveTierRow = function(idx) {
    if (!Array.isArray(window.adminFestiveTiers)) return;
    window.adminFestiveTiers.splice(idx, 1);
    window.renderFestiveTierRows();
};

window.loadFestiveOfferEditor = function(cloudDoc) {
    const offer = (cloudDoc && cloudDoc.festiveOffer) || {
        isActive: false,
        title: 'Festive Treats!',
        subtitle: 'Free dessert unlocked automatically on eligible food orders',
        tiers: []
    };
    const chk = document.getElementById('festive-offer-active');
    const titleEl = document.getElementById('festive-offer-title');
    const subEl = document.getElementById('festive-offer-subtitle');
    if (chk) chk.checked = offer.isActive !== false;
    if (titleEl) titleEl.value = offer.title || 'Festive Treats!';
    if (subEl) subEl.value = offer.subtitle || '';
    window.adminFestiveTiers = Array.isArray(offer.tiers) ? offer.tiers.map(t => ({ ...t })) : [];
    window.updateFestiveOfferBadge();
    window.renderFestiveTierRows();
};

window.saveFestiveOfferSettings = async function(btnEl) {
    const cleanTiers = (window.adminFestiveTiers || [])
        .map(t => ({
            minAmount: Number(t.minAmount) || 0,
            giftName: String(t.giftName || '').trim(),
            badge: `Order ₹${Number(t.minAmount) || 0}+`,
            image: String(t.image || '').trim()
        }))
        .filter(t => t.minAmount > 0 && t.giftName)
        .sort((a, b) => a.minAmount - b.minAmount);

    const payload = {
        festiveOffer: {
            isActive: Boolean(document.getElementById('festive-offer-active')?.checked),
            title: (document.getElementById('festive-offer-title')?.value || 'Festive Treats!').trim(),
            subtitle: (document.getElementById('festive-offer-subtitle')?.value || '').trim(),
            tiers: cleanTiers
        }
    };

    try {
        await apiCallWithProgress('/settings/cloud', 'PUT', payload, {
            label: 'Saving Free-Gift Offer Slabs...',
            buttonEl: btnEl || document.getElementById('festive-offer-save-btn')
        });
        window.showAdminToast('🎁 Free-Gift Offer saved & synced to customer site!', 'success');
        loadStoreSettings();
    } catch (err) {
        window.showAdminToast(err.message || 'Failed to save free-gift offer', 'error');
    }
};

// =======================
// TEMPORARY FEATURED OVERRIDE & POPULAR RANDOMIZER ADMIN CONTROLS
// =======================
window.adminFeaturedOverrideState = {
    isActive: false,
    expiresAt: '',
    priorityProductIds: [],
    includeInPopularPool: true
};

function formatIsoToIstDatetimeLocal(isoStr) {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '';
    const istMs = d.getTime() + (5.5 * 60 * 60 * 1000);
    return new Date(istMs).toISOString().slice(0, 16);
}

function formatIstDatetimeLocalToIso(localVal) {
    if (!localVal || typeof localVal !== 'string') return '';
    const trimmed = localVal.trim();
    if (!trimmed) return '';
    return trimmed.length === 16 ? `${trimmed}:00+05:30` : `${trimmed}+05:30`;
}

window.updateFeaturedOverrideBadge = function() {
    const chk = document.getElementById('featured-override-active');
    const expEl = document.getElementById('featured-override-expires-at');
    const badge = document.getElementById('featured-override-status-badge');
    if (!badge) return;
    const isChecked = Boolean(chk && chk.checked);
    const expIso = formatIstDatetimeLocalToIso(expEl ? expEl.value : '');
    const expMs = expIso ? Date.parse(expIso) : NaN;
    const isExpired = Boolean(expIso && Number.isFinite(expMs) && Date.now() >= expMs);
    if (!isChecked) {
        badge.textContent = '⏸️ PAUSED';
        badge.style.color = '#94a3b8';
    } else if (isExpired) {
        badge.textContent = '⌛ EXPIRED';
        badge.style.color = '#f87171';
    } else {
        badge.textContent = '🟢 ACTIVE';
        badge.style.color = '#4ade80';
    }
};

window.renderFeaturedOverrideSlotRows = function() {
    const listEl = document.getElementById('featured-override-slots-list');
    if (!listEl) return;
    const menus = (Array.isArray(window.cachedMenuItems) ? window.cachedMenuItems : [])
        .filter(m => m && m._id)
        .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    const currentIds = Array.isArray(window.adminFeaturedOverrideState?.priorityProductIds)
        ? window.adminFeaturedOverrideState.priorityProductIds
        : [];

    let html = '';
    for (let i = 0; i < 6; i++) {
        const selectedId = String(currentIds[i] || '');
        const optionsHtml = [`<option value="">-- Select Dish #${i + 1} --</option>`]
            .concat(menus.map(m => {
                const idStr = String(m._id || m.id || '');
                const oosTag = m.isAvailable === false ? ' [OOS]' : '';
                const sel = idStr === selectedId ? 'selected' : '';
                return `<option value="${window.escapeAdminOrderHtml(idStr)}" ${sel}>${window.escapeAdminOrderHtml(m.name || '')} (₹${Number(m.price) || 0})${oosTag}</option>`;
            }))
            .join('');
        html += `
            <div style="background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.09); border-radius:10px; padding:10px 12px;">
                <label class="form-label" style="font-size:11.5px; font-weight:800; color:#38bdf8; margin-bottom:5px; display:block;">New Arrivals Slot #${i + 1}</label>
                <select class="form-control featured-override-slot-select" data-slot-index="${i}" onchange="window.syncFeaturedOverrideSlotState()">${optionsHtml}</select>
            </div>
        `;
    }
    listEl.innerHTML = html;
};

window.syncFeaturedOverrideSlotState = function() {
    const selects = document.querySelectorAll('.featured-override-slot-select');
    const ids = [];
    selects.forEach(sel => {
        if (sel && sel.value) ids.push(String(sel.value).trim());
    });
    window.adminFeaturedOverrideState.priorityProductIds = ids;
};

window.loadFeaturedOverrideEditor = function(cloudDoc) {
    const cfg = (cloudDoc && cloudDoc.featuredOverride) || {
        isActive: false,
        expiresAt: '',
        priorityProductIds: [],
        includeInPopularPool: true
    };
    window.adminFeaturedOverrideState = {
        isActive: cfg.isActive === true,
        expiresAt: cfg.expiresAt || '',
        priorityProductIds: Array.isArray(cfg.priorityProductIds) ? [...cfg.priorityProductIds] : [],
        includeInPopularPool: cfg.includeInPopularPool !== false
    };

    const chk = document.getElementById('featured-override-active');
    const expEl = document.getElementById('featured-override-expires-at');
    const popPoolChk = document.getElementById('featured-override-popular-pool');
    if (chk) chk.checked = window.adminFeaturedOverrideState.isActive;
    if (expEl) expEl.value = formatIsoToIstDatetimeLocal(window.adminFeaturedOverrideState.expiresAt);
    if (popPoolChk) popPoolChk.checked = window.adminFeaturedOverrideState.includeInPopularPool;

    window.updateFeaturedOverrideBadge();
    window.renderFeaturedOverrideSlotRows();
    window.loadAdminPopularPreview();
};

window.loadAdminPopularPreview = async function() {
    const box = document.getElementById('featured-override-popular-preview');
    if (!box) return;
    try {
        const res = await apiCall('/menu/popular');
        const items = Array.isArray(res?.items) ? res.items : [];
        const nextStr = res?.nextRefreshAt ? new Date(res.nextRefreshAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }) : '';
        if (items.length === 0) {
            box.innerHTML = 'No eligible Popular Dishes found.';
            return;
        }
        const badges = items.map(it => {
            const tag = it.pool === 'spotlight' ? '✨' : '🍽️';
            return `<span style="display:inline-flex; align-items:center; gap:4px; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.12); border-radius:999px; padding:3px 9px; font-size:11.5px;">${tag} ${window.escapeAdminOrderHtml(it.name || '')}</span>`;
        }).join(' ');
        box.innerHTML = `
            <div style="font-weight:800; color:#fbbf24; margin-bottom:6px;">🎲 Current Live Homepage Popular Dishes (${items.length})${nextStr ? ` • Next Auto-Refresh ~${nextStr} IST` : ''}</div>
            <div style="display:flex; flex-wrap:wrap; gap:6px;">${badges}</div>
        `;
    } catch (e) {
        box.textContent = 'Could not load Popular Dishes preview.';
    }
};

window.saveFeaturedOverrideSettings = async function(btnEl) {
    window.syncFeaturedOverrideSlotState();
    const isActive = Boolean(document.getElementById('featured-override-active')?.checked);
    const expLocal = document.getElementById('featured-override-expires-at')?.value || '';
    const includeInPopularPool = Boolean(document.getElementById('featured-override-popular-pool')?.checked);
    const seen = new Set();
    const priorityProductIds = [];
    for (const id of (window.adminFeaturedOverrideState.priorityProductIds || [])) {
        if (!id || seen.has(id)) continue;
        seen.add(id);
        priorityProductIds.push(id);
    }

    const payload = {
        featuredOverride: {
            isActive,
            expiresAt: formatIstDatetimeLocalToIso(expLocal),
            priorityProductIds: priorityProductIds.slice(0, 6),
            includeInPopularPool
        }
    };

    try {
        await apiCallWithProgress('/settings/cloud', 'PUT', payload, {
            label: 'Saving Temporary Featured Priority...',
            buttonEl: btnEl || document.getElementById('featured-override-save-btn')
        });
        window.showAdminToast('✨ Featured Priority Override saved & Popular Dishes refreshed!', 'success');
        loadStoreSettings();
    } catch (err) {
        window.showAdminToast(err.message || 'Failed to save featured priority', 'error');
    }
};

window.refreshHomepagePopularDishes = async function(btnEl) {
    const origText = btnEl ? btnEl.innerHTML : '';
    if (btnEl) {
        btnEl.disabled = true;
        btnEl.innerHTML = '⏳ Refreshing...';
    }
    try {
        const res = await apiCall('/menu/popular/refresh', 'POST', {});
        if (!res || res.success === false) {
            throw new Error((res && res.error) || 'Failed to refresh Popular Dishes');
        }
        window.showAdminToast(`🎲 Popular Dishes refreshed (${(res.items || []).length} live dishes)!`, 'success');
        window.loadAdminPopularPreview();
    } catch (err) {
        window.showAdminToast(err.message || 'Refresh failed', 'error');
    } finally {
        if (btnEl) {
            btnEl.disabled = false;
            btnEl.innerHTML = origText;
        }
    }
};

// =======================
// COUPONS LOGIC (Percentage & Flat Multi-type System)
// =======================
window.switchCouponType = function(type) {
    const isPercentage = (type === 'percentage');
    const labelPct = document.getElementById('label-type-percentage');
    const labelFlat = document.getElementById('label-type-flat');
    const valLabel = document.getElementById('coupon-value-label');
    const maxWrap = document.getElementById('coupon-max-discount-wrap');
    const valInput = document.getElementById('coupon-value');

    if (labelPct && labelFlat) {
        if (isPercentage) {
            labelPct.style.borderColor = 'var(--brand-orange)';
            labelFlat.style.borderColor = 'rgba(255,255,255,0.1)';
        } else {
            labelFlat.style.borderColor = 'var(--brand-orange)';
            labelPct.style.borderColor = 'rgba(255,255,255,0.1)';
        }
    }

    if (valLabel) valLabel.textContent = isPercentage ? 'Discount (% Off) *' : 'Flat Discount Amount (₹) *';
    if (valInput) valInput.placeholder = isPercentage ? 'e.g. 30' : 'e.g. 50';
    if (maxWrap) maxWrap.style.display = isPercentage ? 'block' : 'none';

    window.updateCouponDescriptionPreview();
};

window.updateCouponDescriptionPreview = function() {
    const radios = document.getElementsByName('couponTypeRadio');
    let type = 'percentage';
    radios.forEach(r => { if (r.checked) type = r.value; });

    const val = Number(document.getElementById('coupon-value')?.value || 0);
    const minOrd = Number(document.getElementById('coupon-min-order')?.value || 0);
    const descInput = document.getElementById('coupon-description');

    if (descInput && !descInput.dataset.manuallyEdited) {
        if (type === 'percentage') {
            descInput.value = val > 0 ? `Get upto ${val}% OFF on orders above ₹${minOrd}` : '';
        } else {
            descInput.value = val > 0 ? `Flat ₹${val} OFF on orders above ₹${minOrd}` : '';
        }
    }
};

window.openNewCouponModal = function() {
    const form = document.getElementById('coupon-form');
    if (form) form.reset();
    document.getElementById('coupon-id').value = '';
    document.getElementById('coupon-modal-title').textContent = 'Create Promo Coupon';
    
    const descInput = document.getElementById('coupon-description');
    if (descInput) delete descInput.dataset.manuallyEdited;

    const rPct = document.querySelector('input[name="couponTypeRadio"][value="percentage"]');
    if (rPct) rPct.checked = true;
    window.switchCouponType('percentage');

    openModal('coupon-modal');
};

window.editCoupon = function(id) {
    const items = window.cachedCoupons || [];
    const item = items.find(i => String(i._id) === String(id) || String(i.id) === String(id));
    if (!item) return;

    document.getElementById('coupon-modal-title').textContent = 'Edit Promo Coupon';
    document.getElementById('coupon-id').value = item._id || item.id;
    document.getElementById('coupon-code').value = item.code || '';
    
    const isPct = (item.discountType || 'percentage').toLowerCase() === 'percentage';
    const rType = document.querySelector(`input[name="couponTypeRadio"][value="${isPct ? 'percentage' : 'flat'}"]`);
    if (rType) rType.checked = true;
    window.switchCouponType(isPct ? 'percentage' : 'flat');

    document.getElementById('coupon-value').value = item.discount || item.discountValue || 0;
    document.getElementById('coupon-min-order').value = item.minOrder || item.minOrderValue || 0;
    document.getElementById('coupon-max-discount').value = item.maxDiscount || item.maxDiscountAmount || 0;
    
    const descInput = document.getElementById('coupon-description');
    if (descInput) {
        descInput.value = item.description || '';
        descInput.dataset.manuallyEdited = 'true';
    }

    const chkActive = document.getElementById('coupon-active');
    if (chkActive) chkActive.checked = (item.isActive !== false && item.isAvailable !== false);

    openModal('coupon-modal');
};

window.handleSaveCoupon = async function(e) {
    if (e) e.preventDefault();

    const id = document.getElementById('coupon-id').value;
    const radios = document.getElementsByName('couponTypeRadio');
    let discountType = 'percentage';
    radios.forEach(r => { if (r.checked) discountType = r.value; });

    const code = (document.getElementById('coupon-code').value || '').trim().toUpperCase();
    const discount = Number(document.getElementById('coupon-value').value || 0);
    const minOrder = Number(document.getElementById('coupon-min-order').value || 0);
    const maxDiscount = discountType === 'percentage' ? Number(document.getElementById('coupon-max-discount').value || 0) : 0;
    const description = (document.getElementById('coupon-description').value || '').trim() || (discountType === 'percentage' ? `Get upto ${discount}% OFF on orders above ₹${minOrder}` : `Flat ₹${discount} OFF on orders above ₹${minOrder}`);
    const isActive = document.getElementById('coupon-active').checked;

    if (!code) {
        window.showAdminToast('Please enter a coupon code', 'error');
        return;
    }
    if (discount <= 0) {
        window.showAdminToast('Please enter a valid discount amount', 'error');
        return;
    }

    const payload = {
        code,
        discountType,
        discount,
        minOrder,
        maxDiscount,
        description,
        isActive
    };

    const submitBtn = document.querySelector('#coupon-modal button[type="submit"]') || null;
    try {
        if (id) {
            await apiCallWithProgress(`/coupons/${id}`, 'PUT', payload, { label: 'Updating Coupon...', buttonEl: submitBtn });
            window.showAdminToast(`Coupon "${code}" updated successfully!`, 'success');
        } else {
            await apiCallWithProgress('/coupons', 'POST', payload, { label: 'Creating Coupon...', buttonEl: submitBtn });
            window.showAdminToast(`Coupon "${code}" created successfully!`, 'success');
        }
        
        closeModal('coupon-modal');
        await loadCoupons();
    } catch(err) {
        console.error(err);
        window.showAdminToast(err.message || 'Failed to save coupon', 'error');
    }
};

window.renderCoupons = function(filterQuery = '') {
    const tbody = document.getElementById('coupons-tbody');
    if (!tbody) return;
    let items = window.cachedCoupons || [];
    const q = (filterQuery || '').toLowerCase().trim();
    if (q) {
        items = items.filter(c => (c.code && c.code.toLowerCase().includes(q)) || (c.description && c.description.toLowerCase().includes(q)));
    }
    if (items.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:30px; color:var(--text-muted);">No coupons found${q ? ` matching "${q}"` : ''}.</td></tr>`;
        return;
    }

    tbody.innerHTML = items.map(item => {
        const isPct = (item.discountType || 'percentage').toLowerCase() === 'percentage';
        const isActive = (item.isActive !== false && item.isAvailable !== false);
        const discVal = Number(item.discount || item.discountValue || 0);
        const minOrd = Number(item.minOrder || item.minOrderValue || 0);
        const maxCap = Number(item.maxDiscount || item.maxDiscountAmount || 0);

        const typeBadge = isPct 
            ? `<span class="badge" style="background:rgba(240,78,35,0.12); color:var(--brand-orange); border:1px solid rgba(240,78,35,0.3); font-weight:800;">% ${discVal}% OFF${maxCap > 0 ? ` (Max ₹${maxCap})` : ''}</span>`
            : `<span class="badge" style="background:rgba(34,197,94,0.12); color:#4ade80; border:1px solid rgba(34,197,94,0.3); font-weight:800;">₹ Flat ₹${discVal} OFF</span>`;

        const desc = item.description || (isPct ? `Get upto ${discVal}% OFF on orders above ₹${minOrd}` : `Flat ₹${discVal} OFF on orders above ₹${minOrd}`);

        return `
            <tr>
                <td style="font-family:monospace; font-weight:900; color:var(--brand-gold); font-size:14px; letter-spacing:0.5px;">
                    ${item.code}
                </td>
                <td>${typeBadge}</td>
                <td style="font-weight:700; color:#fff;">₹${minOrd}</td>
                <td style="font-size:12.5px; color:#cbd5e1; max-width:250px;">${desc}</td>
                <td>
                    <span class="badge ${isActive ? 'badge-active' : 'badge-closed'}">
                        ${isActive ? 'Live' : 'Hidden'}
                    </span>
                </td>
                <td>
                    <div style="display:flex; gap:6px; align-items:center;">
                        <button type="button" class="btn btn-sm btn-secondary" style="padding:5px 10px; font-size:11.5px;" onclick="window.editCoupon('${item._id || item.id}')" title="Edit Coupon">
                            ✏️ Edit
                        </button>
                        <button type="button" class="btn btn-sm btn-secondary" style="padding:5px 10px; font-size:11px; background:${isActive ? 'rgba(255,255,255,0.05)' : 'rgba(34,197,94,0.12)'}; color:${isActive ? '#e2e8f0' : '#4ade80'};" onclick="window.toggleCoupon('${item._id || item.id}', ${isActive})">
                            ${isActive ? 'Hide' : 'Show'}
                        </button>
                        <button type="button" class="btn btn-sm btn-danger" style="padding:5px 8px; font-size:11px;" onclick="window.deleteCoupon('${item._id || item.id}')" title="Delete Coupon">
                            🗑️
                        </button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');
};

async function loadCoupons() {
    try {
        const items = await apiCall('/coupons');
        window.cachedCoupons = items || [];
        if (typeof renderDynamicDashboard === 'function') renderDynamicDashboard();
        window.renderCoupons(document.getElementById('global-search-input')?.value || '');
    } catch (e) { console.error(e); }
}

window.toggleCoupon = async function(id, currentStatus) {
    try {
        const newStatus = !currentStatus;
        await apiCall(`/coupons/${id}`, 'PUT', { isActive: newStatus, isAvailable: newStatus });
        await loadCoupons();
        window.showAdminToast(`Coupon ${newStatus ? 'is now LIVE' : 'is now HIDDEN'}`, newStatus ? 'success' : 'info');
    } catch (err) {
        console.error(err);
        window.showAdminToast('Failed to update coupon status', 'error');
    }
};

window.deleteCoupon = async function(id) {
    if (await showConfirm('Delete Coupon', 'Are you sure you want to delete this coupon?')) {
        await apiCall(`/coupons/${id}`, 'DELETE');
        await loadCoupons();
        window.showAdminToast('Coupon deleted', 'success');
    }
};

// =======================
// STORE SETTINGS & SCHEDULE LOGIC
// =======================

let cachedStoreSettings = [];

function toggleAutoSchedule(storeId) {
    const autoEl = document.getElementById(`${storeId}-auto`);
    const manualGroup = document.getElementById(`${storeId}-manual-group`);
    if (!autoEl || !manualGroup) return;
    const isAuto = autoEl.checked;
    if (isAuto) {
        manualGroup.style.display = 'none';
    } else {
        manualGroup.style.display = 'block';
        toggleReasonInput(storeId);
    }
}

function toggleReasonInput(storeId) {
    const onlineEl = document.getElementById(`${storeId}-online`);
    const reasonGroup = document.getElementById(`${storeId}-reason-group`);
    if (!onlineEl || !reasonGroup) return;
    const isOnline = onlineEl.checked;
    if (isOnline) {
        reasonGroup.style.display = 'none';
    } else {
        reasonGroup.style.display = 'block';
    }
}

const DAYS_OF_WEEK = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

function openScheduleModal(storeId) {
    const store = cachedStoreSettings.find(s => s.storeId === storeId);
    if (!store) return;
    
    document.getElementById('schedule-store-id').value = storeId;
    document.getElementById('schedule-modal-title').textContent = `Weekly Schedule: ${store.storeName}`;
    
    const container = document.getElementById('schedule-days-container');
    container.innerHTML = '';
    
    const schedule = store.schedule || {};
    
    DAYS_OF_WEEK.forEach(day => {
        const dayData = schedule[day] || { isOpen: day !== 'sunday', openTime: '09:00', closeTime: '22:00', closedReason: 'Closed for the day' };
        
        const dayLabel = day.charAt(0).toUpperCase() + day.slice(1);
        
        const rowHTML = `
            <div style="background:rgba(255,255,255,0.03); padding:16px; border-radius:12px; border:1px solid rgba(255,255,255,0.05);">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
                    <span style="font-weight:700; color:#fff;">${dayLabel}</span>
                    <label style="display:flex; align-items:center; gap:8px; cursor:pointer;">
                        <input type="checkbox" id="sched-open-${day}" ${dayData.isOpen ? 'checked' : ''} onchange="toggleDayInputs('${day}')">
                        <span style="font-size:13px; color:var(--text-secondary);">Open</span>
                    </label>
                </div>
                
                <div id="sched-time-group-${day}" style="display:flex; gap:12px; align-items:center; ${dayData.isOpen ? '' : 'display:none;'}">
                    <div style="flex:1;">
                        <label style="font-size:11px; color:var(--text-secondary);">Open Time</label>
                        <input type="time" id="sched-opentime-${day}" value="${dayData.openTime}" style="width:100%; padding:8px; border-radius:6px; background:rgba(0,0,0,0.3); border:1px solid rgba(255,255,255,0.1); color:#fff;">
                    </div>
                    <span style="color:var(--text-secondary);">to</span>
                    <div style="flex:1;">
                        <label style="font-size:11px; color:var(--text-secondary);">Close Time</label>
                        <input type="time" id="sched-closetime-${day}" value="${dayData.closeTime}" style="width:100%; padding:8px; border-radius:6px; background:rgba(0,0,0,0.3); border:1px solid rgba(255,255,255,0.1); color:#fff;">
                    </div>
                </div>
                
                <div id="sched-reason-group-${day}" style="margin-top:8px; ${!dayData.isOpen ? '' : 'display:none;'}">
                    <label style="font-size:11px; color:var(--text-secondary);">Closed Reason Message (Shown on Website)</label>
                    <input type="text" id="sched-reason-${day}" value="${dayData.closedReason}" placeholder="e.g. Closed on Sundays" style="width:100%; padding:8px; border-radius:6px; background:rgba(0,0,0,0.3); border:1px solid rgba(255,255,255,0.1); color:#fff;">
                </div>
            </div>
        `;
        container.insertAdjacentHTML('beforeend', rowHTML);
    });
    
    openModal('schedule-modal');
}

window.toggleDayInputs = function(day) {
    const isOpen = document.getElementById(`sched-open-${day}`).checked;
    document.getElementById(`sched-time-group-${day}`).style.display = isOpen ? 'flex' : 'none';
    document.getElementById(`sched-reason-group-${day}`).style.display = !isOpen ? 'block' : 'none';
}

document.getElementById('schedule-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const storeId = document.getElementById('schedule-store-id').value;
    
    const newSchedule = {};
    DAYS_OF_WEEK.forEach(day => {
        newSchedule[day] = {
            isOpen: document.getElementById(`sched-open-${day}`).checked,
            openTime: document.getElementById(`sched-opentime-${day}`).value,
            closeTime: document.getElementById(`sched-closetime-${day}`).value,
            closedReason: document.getElementById(`sched-reason-${day}`).value
        };
    });
    
    const submitBtn = e.target?.querySelector('button[type="submit"]') || null;
    try {
        await apiCallWithProgress(`/settings/${storeId}`, 'PUT', { schedule: newSchedule }, { label: 'Saving Opening Hours...', buttonEl: submitBtn });
        closeModal('schedule-modal');
        window.showAdminToast('Weekly Schedule Saved & Synced!', "success");
        loadStoreSettings();
    } catch (err) {
        window.showAdminToast(err.message || 'Error saving schedule', "error");
    }
});

function formatAdmin12HourTime(time24, fallback = '11:00 AM') {
    if (!time24 || typeof time24 !== 'string' || !time24.includes(':')) return fallback;
    const [h, m] = time24.split(':').map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return fallback;
    const suffix = h >= 12 ? 'PM' : 'AM';
    return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${suffix}`;
}

function renderDynamicScheduleSummaries(cloudDoc, outletDoc) {
    const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const istNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
    const todayKey = days[istNow.getDay()];

    if (cloudDoc && cloudDoc.schedule) {
        const sched = cloudDoc.schedule;
        const todaySched = sched[todayKey] || { isOpen: true, openTime: '11:00', closeTime: '22:30' };
        const todayOpen12 = formatAdmin12HourTime(todaySched.openTime, '11:00 AM');
        const todayClose12 = formatAdmin12HourTime(todaySched.closeTime, '10:30 PM');

        const openSlots = DAYS_OF_WEEK.filter(d => sched[d] && sched[d].isOpen !== false);
        const allSameHours = openSlots.length === 7 && openSlots.every(d => sched[d].openTime === todaySched.openTime && sched[d].closeTime === todaySched.closeTime);

        const dbHoursEl = document.getElementById('db-hours-label');
        if (dbHoursEl) {
            dbHoursEl.textContent = todaySched.isOpen !== false ? `${todayOpen12} - ${todayClose12}` : 'Closed Today';
        }

        const cloudSummaryEl = document.getElementById('cloud-schedule-summary');
        if (cloudSummaryEl) {
            if (allSameHours) {
                cloudSummaryEl.innerHTML = `🟢 Daily: ${todayOpen12} – ${todayClose12} <span style="font-size:12px; color:var(--text-muted); font-weight:normal;">(Monday – Sunday)</span>`;
            } else {
                cloudSummaryEl.innerHTML = `🟢 Today (${todayKey.charAt(0).toUpperCase() + todayKey.slice(1)}): ${todaySched.isOpen !== false ? `${todayOpen12} – ${todayClose12}` : 'Closed'} <span style="font-size:12px; color:var(--text-muted); font-weight:normal;">(${openSlots.length}/7 days open)</span>`;
            }
        }

        const cloudAutoDescEl = document.getElementById('cloud-auto-desc');
        if (cloudAutoDescEl) {
            cloudAutoDescEl.textContent = todaySched.isOpen !== false
                ? `Auto opens at ${todayOpen12} & closes at ${todayClose12} IST`
                : 'Closed today per 7-Day Schedule (IST)';
        }
    }

    if (outletDoc && outletDoc.schedule) {
        const oSched = outletDoc.schedule;
        const openDays = DAYS_OF_WEEK.filter(d => oSched[d] && oSched[d].isOpen !== false);
        const closedDays = DAYS_OF_WEEK.filter(d => !oSched[d] || oSched[d].isOpen === false);
        const outletSummaryEl = document.getElementById('outlet-schedule-summary');
        if (outletSummaryEl) {
            if (openDays.length > 0) {
                const sample = oSched[openDays[0]];
                const oStart = formatAdmin12HourTime(sample.openTime, '07:00 AM');
                const oEnd = formatAdmin12HourTime(sample.closeTime, '10:00 PM');
                const closedTxt = closedDays.length > 0
                    ? `🔴 ${closedDays.map(d => d.slice(0, 3).replace(/^./, c => c.toUpperCase())).join(', ')}: Closed`
                    : 'All 7 Days Open';
                outletSummaryEl.innerHTML = `<span>🟢 ${openDays.length === 7 ? 'Daily' : `${openDays.length} Days`}: ${oStart} – ${oEnd}</span><span style="color:${closedDays.length ? '#ef4444' : '#4ade80'};">${closedTxt}</span>`;
            } else {
                outletSummaryEl.innerHTML = `<span style="color:#ef4444;">🔴 Currently Closed on all 7 scheduled days</span>`;
            }
        }
    }
}

async function loadStoreSettings() {
    try {
        const settings = await apiCall('/settings');
        if (!Array.isArray(settings)) return;
        cachedStoreSettings = settings;
        
        let anyOnline = false;

        // Primary signal: cloud kitchen online status drives the header pill.
        // If cloud is explicitly offline (isOnline===false), the whole ordering is paused.
        const cloudDoc  = settings.find(s => s.storeId === 'cloud');
        const outletDoc = settings.find(s => s.storeId === 'outlet');
        if (cloudDoc) {
            // Cloud kitchen is the master — use its live/scheduled value
            anyOnline = cloudDoc.isOnline !== false;
            if (typeof window.loadFestiveOfferEditor === 'function') {
                window.loadFestiveOfferEditor(cloudDoc);
            }
            if (typeof window.loadFeaturedOverrideEditor === 'function') {
                window.loadFeaturedOverrideEditor(cloudDoc);
            }
        } else {
            // Fallback: any store online
            settings.forEach(s => { if (s.isOnline) anyOnline = true; });
        }

        renderDynamicScheduleSummaries(cloudDoc, outletDoc);
            
        // Populate each store's toggle controls
        settings.forEach(setting => {
            const idPrefix = setting.storeId;
            const autoEl    = document.getElementById(`${idPrefix}-auto`);
            const isOnlineEl = document.getElementById(`${idPrefix}-online`);
            const reasonEl  = document.getElementById(`${idPrefix}-reason`);
            if (autoEl && isOnlineEl && reasonEl) {
                autoEl.checked    = setting.autoSchedule || false;
                isOnlineEl.checked = setting.isOnline;
                reasonEl.value    = setting.offlineReason || '';
                toggleAutoSchedule(idPrefix);
            }
        });

        // Populate Distance Delivery Pricing
        const cloudSetting = settings.find(s => s.storeId === 'cloud') || settings[0];
        if (cloudSetting) {
            const rateEl = document.getElementById('setting-delivery-rate-km');
            const timeEl = document.getElementById('setting-delivery-est-time');
            if (rateEl) {
                const rate = cloudSetting.deliveryRateKm !== undefined ? cloudSetting.deliveryRateKm : (cloudSetting.deliveryRate || 30);
                rateEl.value = rate;
            }
            if (timeEl && cloudSetting.deliveryEstTime) timeEl.value = cloudSetting.deliveryEstTime;
        }

        // Update Header Switch & Dashboard Status Indicators
        const headerSwitch = document.getElementById('header-store-switch');
        const storeIndicator = document.getElementById('store-status-indicator');
        const storeStatusLabel = document.getElementById('store-status-label');
        const headerStatusPill = document.getElementById('header-status-pill');
        const headerStatusText = document.getElementById('header-status-text');
        const dbStoreStatusBadge = document.getElementById('db-store-status-badge');
        const dbTodayPill = document.getElementById('db-today-schedule-pill');
        const dbOrderingStatus = document.getElementById('db-ordering-status');
        const dbDeliveryStatus = document.getElementById('db-delivery-status');

        const isAutoCloud = Boolean(cloudDoc && cloudDoc.autoSchedule);
        const openHeaderText = isAutoCloud ? 'Restaurant Open (Auto)' : 'Restaurant Open';
        const closedHeaderText = isAutoCloud ? 'Auto Closed (Schedule)' : 'Restaurant Closed';

        if (anyOnline) {
            if (headerSwitch) headerSwitch.checked = true;
            if (storeIndicator) storeIndicator.classList.remove('offline');
            if (storeStatusLabel) storeStatusLabel.textContent = openHeaderText;
            if (headerStatusPill) headerStatusPill.classList.remove('offline');
            if (headerStatusText) headerStatusText.textContent = openHeaderText;
            if (dbStoreStatusBadge) {
                dbStoreStatusBadge.className = 'badge active';
                dbStoreStatusBadge.textContent = isAutoCloud ? '● Open (Auto)' : '● Open';
            }
            if (dbTodayPill) {
                dbTodayPill.className = 'status-badge-pill active';
                dbTodayPill.textContent = 'Open';
            }
            if (dbOrderingStatus) {
                dbOrderingStatus.className = 'status-badge-pill active';
                dbOrderingStatus.textContent = 'Enabled';
            }
            if (dbDeliveryStatus) {
                dbDeliveryStatus.className = 'status-badge-pill active';
                dbDeliveryStatus.textContent = 'Enabled';
            }
        } else {
            if (headerSwitch) headerSwitch.checked = false;
            if (storeIndicator) storeIndicator.classList.add('offline');
            if (storeStatusLabel) storeStatusLabel.textContent = closedHeaderText;
            if (headerStatusPill) headerStatusPill.classList.add('offline');
            if (headerStatusText) headerStatusText.textContent = closedHeaderText;
            if (dbStoreStatusBadge) {
                dbStoreStatusBadge.className = 'badge cancelled';
                dbStoreStatusBadge.textContent = isAutoCloud ? '● Auto Closed' : '● Closed';
            }
            if (dbTodayPill) {
                dbTodayPill.className = 'status-badge-pill danger';
                dbTodayPill.textContent = 'Closed';
            }
            if (dbOrderingStatus) {
                dbOrderingStatus.className = 'status-badge-pill danger';
                dbOrderingStatus.textContent = 'Paused (Offline)';
            }
            if (dbDeliveryStatus) {
                dbDeliveryStatus.className = 'status-badge-pill danger';
                dbDeliveryStatus.textContent = 'Paused (Offline)';
            }
        }
        if (typeof renderDynamicDashboard === 'function') renderDynamicDashboard();

        // Populate Maintenance Mode UI Controls
        const maintenanceToggle = document.getElementById('global-maintenance-toggle');
        const maintenanceInput = document.getElementById('maintenance-message-input');
        const maintenanceBadge = document.getElementById('maintenance-status-badge');
        
        const isMaintenance = settings.some(s => s.isMaintenanceMode === true);
        const maintMsg = (settings.find(s => s.maintenanceMessage) || {}).maintenanceMessage || '';

        if (maintenanceToggle) maintenanceToggle.checked = isMaintenance;
        if (maintenanceInput && maintMsg) maintenanceInput.value = maintMsg;
        if (maintenanceBadge) {
            if (isMaintenance) {
                maintenanceBadge.style.background = 'rgba(239, 68, 68, 0.15)';
                maintenanceBadge.style.color = '#f87171';
                maintenanceBadge.style.border = '1px solid rgba(239, 68, 68, 0.4)';
                maintenanceBadge.innerHTML = '🚨 UNDER MAINTENANCE (Customers Blocked)';
            } else {
                maintenanceBadge.style.background = 'rgba(34, 197, 94, 0.15)';
                maintenanceBadge.style.color = '#4ade80';
                maintenanceBadge.style.border = '1px solid rgba(34, 197, 94, 0.3)';
                maintenanceBadge.innerHTML = '🟢 LIVE (Website Active)';
            }
        }

        // Auto-reopen if offlineUntil timer has expired
        autoReopenIfTimePassed();

        if (typeof window.loadDeliveryBoys === 'function') window.loadDeliveryBoys();
        if (typeof window.loadRiderApplications === 'function') window.loadRiderApplications();
    } catch (e) { console.error(e); }
}

window.toggleMaintenanceMode = async function(isMaintenance) {
    try {
        const msg = document.getElementById('maintenance-message-input')?.value || 'We are currently upgrading our website to serve you better! In the meantime, our kitchen is open — please place your order directly via Call, WhatsApp, or Zomato below.';
        await apiCall('/settings/cloud', 'PUT', { isMaintenanceMode: isMaintenance, maintenanceMessage: msg });
        
        const badge = document.getElementById('maintenance-status-badge');
        if (badge) {
            if (isMaintenance) {
                badge.style.background = 'rgba(239, 68, 68, 0.15)';
                badge.style.color = '#f87171';
                badge.style.border = '1px solid rgba(239, 68, 68, 0.4)';
                badge.innerHTML = '🚨 UNDER MAINTENANCE (Customers Blocked)';
                window.showAdminToast('🛠️ Website is now in Maintenance Mode!', 'warning');
            } else {
                badge.style.background = 'rgba(34, 197, 94, 0.15)';
                badge.style.color = '#4ade80';
                badge.style.border = '1px solid rgba(34, 197, 94, 0.3)';
                badge.innerHTML = '🟢 LIVE (Website Active)';
                window.showAdminToast('✅ Website is now LIVE for all customers!', 'success');
            }
        }
        loadStoreSettings();
    } catch(e) {
        window.showAdminToast('Error updating maintenance mode', 'error');
    }
};

window.saveMaintenanceMessage = async function() {
    const isMaintenance = document.getElementById('global-maintenance-toggle')?.checked || false;
    const msg = document.getElementById('maintenance-message-input')?.value || '';
    try {
        await apiCall('/settings/cloud', 'PUT', { isMaintenanceMode: isMaintenance, maintenanceMessage: msg });
        window.showAdminToast('Maintenance notice saved!', 'success');
    } catch(e) {
        window.showAdminToast('Error saving maintenance notice', 'error');
    }
};

async function saveStoreSetting(storeId) {
    const autoSchedule = document.getElementById(`${storeId}-auto`).checked;
    const isOnline = document.getElementById(`${storeId}-online`).checked;
    const offlineReason = document.getElementById(`${storeId}-reason`).value;
    
    try {
        await apiCall(`/settings/${storeId}`, 'PUT', { autoSchedule, isOnline, offlineReason });
        window.showAdminToast(`${storeId.toUpperCase()} settings saved!`, 'success');
        loadStoreSettings();
    } catch (e) {
        window.showAdminToast(`Error saving ${storeId} settings`, "error");
    }
}

// ==========================================
// ZOMATO/SWIGGY-STYLE OFFLINE / STATUS FLOW CONTROLLER
// ==========================================
let currentOfflineMode = 'now';

window.openOfflineStatusModal = async function() {
    const modal = document.getElementById('offline-status-modal');
    if (!modal) return;

    // Refresh live store state
    try {
        const settings = await apiCall('/settings');
        cachedStoreSettings = settings;
    } catch(e) {}

    const settings = cachedStoreSettings || [];
    const cloudDoc = settings.find(s => s.storeId === 'cloud');
    const isOnline = cloudDoc ? (cloudDoc.isOnline !== false) : settings.some(s => s.isOnline !== false);
    const store = cloudDoc || settings[0] || {};

    const badgeEl = document.getElementById('offline-modal-current-badge');
    const quickOnlineBtn = document.getElementById('offline-modal-quick-online-btn');

    if (isOnline) {
        if (badgeEl) {
            badgeEl.innerHTML = `<span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:#22c55e;"></span><span style="color:#4ade80; font-weight:700;">Receiving orders (Online)</span>`;
        }
        if (quickOnlineBtn) quickOnlineBtn.style.display = 'none';
        goToOfflineStep(1);
    } else {
        const reason = store.offlineReason || 'Kitchen is offline';
        const dur = store.offlineDuration || 'Until turned back on';
        if (badgeEl) {
            badgeEl.innerHTML = `<span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:#ef4444;"></span><span style="color:#f87171; font-weight:700;">Offline (${reason})</span>`;
        }
        if (quickOnlineBtn) quickOnlineBtn.style.display = 'inline-block';
        goToOfflineStep(1);
    }

    modal.classList.remove('hidden');
    modal.classList.add('show');
};

window.quickToggleStoreModal = window.openOfflineStatusModal;

window.goToOfflineStep = function(stepNum, mode = null) {
    if (mode) currentOfflineMode = mode;
    if (mode === 'schedule') {
        closeModal('offline-status-modal');
        openScheduleModal('cloud');
        return;
    }

    document.getElementById('offline-step-1').style.display = stepNum === 1 ? 'block' : 'none';
    document.getElementById('offline-step-2').style.display = stepNum === 2 ? 'block' : 'none';
    document.getElementById('offline-step-3').style.display = stepNum === 3 ? 'block' : 'none';
};

window.confirmGoOffline = async function() {
    const reasonRadio = document.querySelector('input[name="offline-reason-radio"]:checked')?.value || 'Temporarily closed';
    const customReason = document.getElementById('offline-custom-reason-input')?.value?.trim();
    const finalReason = customReason || reasonRadio;

    const duration = document.querySelector('input[name="offline-duration-radio"]:checked')?.value || '30 minutes';

    // Optimistic UI Update (Immediate visual feedback)
    const headerSwitch = document.getElementById('header-store-switch');
    const storeIndicator = document.getElementById('store-status-indicator');
    const storeStatusLabel = document.getElementById('store-status-label');
    const dbStoreStatusBadge = document.getElementById('db-store-status-badge');
    const dbTodayPill = document.getElementById('db-today-schedule-pill');
    const dbOrderingStatus = document.getElementById('db-ordering-status');
    const dbDeliveryStatus = document.getElementById('db-delivery-status');

    if (headerSwitch) headerSwitch.checked = false;
    if (storeIndicator) storeIndicator.classList.add('offline');
    if (storeStatusLabel) storeStatusLabel.textContent = 'Restaurant Closed';
    if (dbStoreStatusBadge) { dbStoreStatusBadge.className = 'badge cancelled'; dbStoreStatusBadge.textContent = '● Closed'; }
    if (dbTodayPill) { dbTodayPill.className = 'status-badge-pill danger'; dbTodayPill.textContent = 'Closed'; }
    if (dbOrderingStatus) { dbOrderingStatus.className = 'status-badge-pill danger'; dbOrderingStatus.textContent = 'Paused (Offline)'; }
    if (dbDeliveryStatus) { dbDeliveryStatus.className = 'status-badge-pill danger'; dbDeliveryStatus.textContent = 'Paused (Offline)'; }

    // Calculate offlineUntil ISO date
    const now = new Date();
    let untilDate = new Date(now);
    if (duration === '30 minutes') {
        untilDate = new Date(now.getTime() + 30 * 60 * 1000);
    } else if (duration === '2 hours') {
        untilDate = new Date(now.getTime() + 2 * 60 * 60 * 1000);
    } else if (duration === 'Tomorrow, opening time') {
        untilDate.setDate(untilDate.getDate() + 1);
        const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
        const tmrKey = days[untilDate.getDay()];
        const cloudDoc = (cachedStoreSettings || []).find(s => s.storeId === 'cloud');
        const openStr = cloudDoc?.schedule?.[tmrKey]?.openTime || '11:00';
        const [oh, om] = String(openStr).split(':').map(Number);
        untilDate.setHours(Number.isFinite(oh) ? oh : 11, Number.isFinite(om) ? om : 0, 0, 0);
    } else {
        untilDate = null;
    }

    const payload = {
        isOnline: false,
        offlineReason: finalReason,
        offlineDuration: duration,
        offlineUntil: untilDate ? untilDate.toISOString() : '',
        offlineType: currentOfflineMode
    };

    try {
        await apiCall('/settings/cloud', 'PUT', payload);
        await apiCall('/settings/outlet', 'PUT', payload);

        window.showAdminToast(`🔴 Restaurant is now OFFLINE (${finalReason})`, 'warning', 'Restaurant Closed');
        closeModal('offline-status-modal');
        loadStoreSettings();
    } catch(e) {
        console.error(e);
        window.showAdminToast('Failed to update restaurant status', 'error');
        loadStoreSettings();
    }
};

window.confirmGoOnline = async function() {
    // Optimistic UI Update (Immediate visual feedback)
    const headerSwitch = document.getElementById('header-store-switch');
    const storeIndicator = document.getElementById('store-status-indicator');
    const storeStatusLabel = document.getElementById('store-status-label');
    const dbStoreStatusBadge = document.getElementById('db-store-status-badge');
    const dbTodayPill = document.getElementById('db-today-schedule-pill');
    const dbOrderingStatus = document.getElementById('db-ordering-status');
    const dbDeliveryStatus = document.getElementById('db-delivery-status');

    if (headerSwitch) headerSwitch.checked = true;
    if (storeIndicator) storeIndicator.classList.remove('offline');
    if (storeStatusLabel) storeStatusLabel.textContent = 'Restaurant Open';
    if (dbStoreStatusBadge) { dbStoreStatusBadge.className = 'badge active'; dbStoreStatusBadge.textContent = '● Open'; }
    if (dbTodayPill) { dbTodayPill.className = 'status-badge-pill active'; dbTodayPill.textContent = 'Open'; }
    if (dbOrderingStatus) { dbOrderingStatus.className = 'status-badge-pill active'; dbOrderingStatus.textContent = 'Enabled'; }
    if (dbDeliveryStatus) { dbDeliveryStatus.className = 'status-badge-pill active'; dbDeliveryStatus.textContent = 'Enabled'; }

    const payload = {
        isOnline: true,
        offlineReason: '',
        offlineDuration: '',
        offlineUntil: ''
    };

    try {
        await apiCall('/settings/cloud', 'PUT', payload);
        await apiCall('/settings/outlet', 'PUT', payload);

        window.showAdminToast(`🟢 Restaurant is now ONLINE & Receiving Orders!`, 'success', 'Restaurant Open');
        closeModal('offline-status-modal');
        loadStoreSettings();
    } catch(e) {
        console.error(e);
        window.showAdminToast('Failed to update restaurant status', 'error');
        loadStoreSettings();
    }
};

// ---------------------------------------------------------------
// AUTO-REOPEN: If offlineUntil has passed, automatically go online
// Called every time store settings are refreshed.
// ---------------------------------------------------------------
async function autoReopenIfTimePassed() {
    if (!cachedStoreSettings || !cachedStoreSettings.length) return;

    const offlineStore = cachedStoreSettings.find(s => s.isOnline === false && s.offlineUntil);
    if (!offlineStore) return;

    const untilDate = new Date(offlineStore.offlineUntil);
    if (isNaN(untilDate.getTime())) return;
    if (untilDate > new Date()) return; // still in the future — wait

    // Time has passed — auto go online
    console.log('[LittiWale Admin] offlineUntil has passed — auto going online');
    try {
        const payload = { isOnline: true, offlineReason: '', offlineDuration: '', offlineUntil: '' };
        await apiCall('/settings/cloud', 'PUT', payload);
        await apiCall('/settings/outlet', 'PUT', payload);
        window.showAdminToast('🟢 Restaurant auto-reopened (timer expired)', 'success', 'Back Online!');
        loadStoreSettings();
    } catch(e) {
        console.error('[AutoReopen]', e);
    }
}

// Start (existing 3s live poll already calls loadStoreSettings continuously while logged in)
init();








// ==========================================
// UNIFIED 4-SUB-TAB CMS MANAGEMENT SYSTEM (V4)
// ==========================================

// Sub-Tab Switcher
window.switchCmsSubTab = function(subTabId) {
    const tabBtns = document.querySelectorAll('.cms-sub-tab-btn, .cms-tab-btn');
    const tabContents = document.querySelectorAll('.cms-sub-content, .cms-tab-content');

    tabBtns.forEach(btn => {
        const target = btn.getAttribute('data-cms-tab') || btn.getAttribute('data-subtab');
        if (target === subTabId) {
            btn.classList.add('active');
        } else {
            btn.classList.remove('active');
        }
    });

    tabContents.forEach(content => {
        if (content.id === subTabId) {
            content.classList.remove('hidden');
            content.classList.add('active');
        } else {
            content.classList.add('hidden');
            content.classList.remove('active');
        }
    });

    if (subTabId === 'reels-tab') fetchReels();
    if (subTabId === 'announcements-tab') {
        if (typeof fetchCmsAnnouncements === 'function') fetchCmsAnnouncements();
        else if (typeof loadAnnouncements === 'function') loadAnnouncements();
    }
    if (subTabId === 'reviews-tab') loadCustomerReviews();
    if (subTabId === 'deals-tab') fetchCmsDeals();
    if (subTabId === 'hero-tab') loadHeroCmsSettings();
};

// --- SUB-TAB 1: SOCIAL PRESENCE (INSTAGRAM REELS) ---
async function fetchReels() {
    const cached = sessionStorage.getItem('adminCachedReels');
    if (cached) {
        try {
            adminReelsList = JSON.parse(cached);
            renderAdminReels();
        } catch(e) {}
    }
    try {
        const res = await fetch(`${API_URL}/reels`);
        const data = await res.json();
        if (data && Array.isArray(data)) {
            adminReelsList = data;
            sessionStorage.setItem('adminCachedReels', JSON.stringify(data));
            renderAdminReels();
        }
    } catch (err) {
        console.error('Error fetching reels:', err);
    }
}

function renderAdminReels() {
    const container = document.getElementById('cms-reels-grid') || document.getElementById('media-grid-container');
    if (!container) return;

    if (!adminReelsList || adminReelsList.length === 0) {
        container.innerHTML = '<div style="color:var(--text-muted); grid-column:1/-1; padding:30px; text-align:center;">No Social Presence reels added yet. Click "+ Add Instagram Reel" to create one.</div>';
        return;
    }

    container.innerHTML = adminReelsList.map(reel => {
        return `
            <div class="card" style="background:#18181c; border-radius:16px; overflow:hidden; border:1px solid rgba(255,255,255,0.1); display:flex; flex-direction:column; justify-content:space-between; box-shadow:0 10px 25px rgba(0,0,0,0.5);">
                <div style="position:relative; aspect-ratio:4/3; width:100%; overflow:hidden; background:#0c0c0e;">
                    <img src="${reel.image || 'images/logo.png'}" style="width:100%; height:100%; object-fit:cover; display:block;" onerror="this.onerror=null; this.src='images/logo.png'">
                    <span style="position:absolute; top:12px; left:12px; background:${reel.badge === 'Loved' ? '#ec4899' : '#f97316'}; color:#fff; font-size:0.75rem; font-weight:bold; padding:4px 12px; border-radius:20px; box-shadow:0 4px 10px rgba(0,0,0,0.4);">${reel.badge || 'Popular'}</span>
                </div>
                <div style="padding:16px;">
                    <h4 style="font-size:1rem; color:#fff; font-weight:700; margin-bottom:6px;">${reel.title || 'Customer Review'}</h4>
                    <a href="${reel.link}" target="_blank" style="font-size:0.78rem; color:#60a5fa; text-decoration:none; word-break:break-all; display:block; margin-bottom:14px;">🔗 ${reel.link}</a>
                    <div style="display:flex; gap:8px;">
                        <button class="btn btn-outline" style="flex:1; padding:8px; font-size:0.85rem; border-radius:8px; background:rgba(255,255,255,0.08); border:1px solid rgba(255,255,255,0.2); color:#fff; cursor:pointer;" onclick="window.editReel('${reel._id}')">Edit</button>
                        <a href="${reel.image}" download="reel_thumbnail.png" target="_blank" class="btn btn-outline" style="padding:8px 12px; font-size:0.85rem; border-radius:8px; background:rgba(255,255,255,0.08); border:1px solid rgba(255,255,255,0.2); color:#4ade80; text-decoration:none; text-align:center;" title="Download Base64 Image">📥</a>
                        <button class="btn btn-danger" style="padding:8px 14px; font-size:0.85rem; border-radius:8px; background:#ef4444; color:#fff; border:none; cursor:pointer;" onclick="window.deleteReel('${reel._id}')">Delete</button>
                    </div>
                </div>
            </div>
        `;
    }).join('');
}

let currentReelImageBase64 = '';

window.openReelModal = function(reel = null) {
    const modal = document.getElementById('reel-modal');
    if (!modal) return;
    
    document.getElementById('reel-modal-title').textContent = reel ? 'Edit Instagram Reel' : 'Add New Instagram Reel';
    document.getElementById('reel-id').value = reel ? reel._id : '';
    document.getElementById('reel-title').value = reel ? (reel.title || '') : '';
    document.getElementById('reel-badge').value = reel ? (reel.badge || 'Popular') : 'Popular';
    document.getElementById('reel-link').value = reel ? (reel.link || '') : '';
    
    currentReelImageBase64 = (reel && reel.image) ? reel.image : '';
    const fileInput = document.getElementById('reel-image-file');
    if (fileInput) fileInput.value = '';
    
    const previewContainer = document.getElementById('reel-thumb-preview');
    if (previewContainer) {
        if (currentReelImageBase64) {
            previewContainer.innerHTML = `<img src="${currentReelImageBase64}" style="width:100%; height:100%; object-fit:contain;">`;
            previewContainer.style.display = 'block';
        } else {
            previewContainer.innerHTML = '<div style="display:flex; align-items:center; justify-content:center; height:100%; color:var(--text-dim); font-size:12px;">No image uploaded yet</div>';
            previewContainer.style.display = 'block';
        }
    }

    modal.classList.add('active');
    modal.classList.remove('hidden');
    modal.style.display = 'flex';
};

window.closeReelModal = function() {
    window.closeModal('reel-modal');
};

document.getElementById('reel-image-file')?.addEventListener('change', async function(e) {
    const file = e.target.files[0];
    if (!file) return;
    try {
        currentReelImageBase64 = await window.compressImageToWebP(file, 800, 0.85);
        const previewContainer = document.getElementById('reel-thumb-preview');
        if (previewContainer) {
            previewContainer.innerHTML = `<img src="${currentReelImageBase64}" style="width:100%; height:100%; object-fit:contain;">`;
            previewContainer.style.display = 'block';
        }
    } catch(err) {
        console.error('Error compressing reel image:', err);
    }
});

window.editReel = function(id) {
    const reel = (adminReelsList || []).find(r => r._id === id);
    if (reel) window.openReelModal(reel);
};

window.saveReelCms = async function(event) {
    event.preventDefault();
    const id = document.getElementById('reel-id').value;
    const title = document.getElementById('reel-title').value;
    const badge = document.getElementById('reel-badge').value;
    const link = document.getElementById('reel-link').value;
    const image = currentReelImageBase64;

    const payload = { title, badge, link, image };
    const method = id ? 'PUT' : 'POST';
    const endpoint = id ? `/reels/${id}` : '/reels';
    const submitBtn = event?.submitter || document.querySelector('#reel-modal button[type="submit"]') || null;

    try {
        await apiCallWithProgress(endpoint, method, payload, { label: id ? 'Updating Reel...' : 'Uploading Reel...', buttonEl: submitBtn });
        window.showAdminToast(id ? 'Reel updated successfully!' : 'New Reel added!', 'success');
        window.closeModal('reel-modal');
        fetchReels();
    } catch(err) {
        window.showAdminToast(err.message || 'Error saving reel', 'error');
    }
};

window.deleteReel = async function(id) {
    if (!confirm('Are you sure you want to delete this Instagram reel?')) return;
    try {
        const res = await fetch(`${API_URL}/reels/${id}`, {
            method: 'DELETE',
            headers: {
                'x-admin-pin': authPin,
                'x-pin': authPin
            }
        });
        if (res.ok) {
            window.showAdminToast('Reel deleted successfully!', 'success');
            fetchReels();
        } else {
            window.showAdminToast('Failed to delete reel', 'error');
        }
    } catch (err) {
        window.showAdminToast('Error deleting reel', 'error');
    }
};

// --- SUB-TAB 2: ANNOUNCEMENTS ---
async function fetchCmsAnnouncements() {
    const container = document.getElementById('cms-announcements-grid');
    if (!container) return;

    const render = (announcements) => {
        if (!announcements || announcements.length === 0) {
            container.innerHTML = '<div style="color:#aaa; grid-column:1/-1;">No announcements uploaded yet. Click "+ Add Announcement Banner" to create one.</div>';
            return;
        }
        container.innerHTML = announcements.map(a => `
            <div class="card" style="background:#18181c; border-radius:16px; overflow:hidden; border:1px solid rgba(255,255,255,0.1); padding:16px; display:flex; flex-direction:column; justify-content:space-between;">
                <div>
                    <div style="aspect-ratio:16/9; width:100%; border-radius:12px; overflow:hidden; background:#000; margin-bottom:12px;">
                        <img src="${a.image || 'images/logo.png'}" style="width:100%; height:100%; object-fit:cover;" onerror="this.onerror=null; this.src='images/logo.png'">
                    </div>
                    <div style="font-weight:bold; color:#fff; font-size:1rem; margin-bottom:6px;">${a.title || 'Announcement Banner'}</div>
                    <div style="font-size:0.85rem; color:${a.isActive !== false ? '#4ade80' : '#ef4444'}; font-weight:600; margin-bottom:14px;">
                        ${a.isActive !== false ? '🟢 Status: Active (Live on Website)' : '🔴 Status: Hidden (Inactive)'}
                    </div>
                </div>
                <div style="display:flex; gap:10px;">
                    <button class="btn btn-outline" style="flex:1; padding:8px; font-size:0.85rem; border-radius:8px; background:rgba(255,255,255,0.08); border:1px solid rgba(255,255,255,0.2); color:#fff; cursor:pointer;" onclick="window.toggleAnnouncementActive('${a._id}', ${a.isActive !== false})">
                        ${a.isActive !== false ? '👁️ Hide' : '👁️ Show (Activate)'}
                    </button>
                    <button class="btn btn-danger" style="padding:8px 14px; font-size:0.85rem; border-radius:8px; background:#ef4444; color:#fff; border:none; cursor:pointer;" onclick="window.deleteAnnouncementCms('${a._id}')">🗑️ Delete</button>
                </div>
            </div>
        `).join('');
    };

    const cached = sessionStorage.getItem('adminCachedAnnouncements');
    if (cached) {
        try { render(JSON.parse(cached)); } catch(e) {}
    }

    try {
        const res = await fetch(`${API_URL}/announcements`);
        const announcements = await res.json();
        if (announcements && Array.isArray(announcements)) {
            sessionStorage.setItem('adminCachedAnnouncements', JSON.stringify(announcements));
            render(announcements);
        }
    } catch(e) {
        if (!cached) container.innerHTML = '<div style="color:#ef4444;">Failed to load announcements.</div>';
    }
}

window.toggleAnnouncementActive = async function(id, currentActive) {
    try {
        const res = await fetch(`${API_URL}/announcements/${id}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'x-admin-pin': authPin,
                'x-pin': authPin
            },
            body: JSON.stringify({ isActive: !currentActive })
        });
        if (res.ok) {
            window.showAdminToast(currentActive ? 'Announcement hidden from website' : 'Announcement activated live!', 'success');
            fetchCmsAnnouncements();
        } else {
            window.showAdminToast('Failed to update announcement status', 'error');
        }
    } catch(e) {
        window.showAdminToast('Error updating announcement', 'error');
    }
};

window.deleteAnnouncementCms = async function(id) {
    if (!confirm('Are you sure you want to delete this announcement banner?')) return;
    try {
        const res = await fetch(`${API_URL}/announcements/${id}`, {
            method: 'DELETE',
            headers: {
                'x-admin-pin': authPin,
                'x-pin': authPin
            }
        });
        if (res.ok) {
            window.showAdminToast('Announcement deleted successfully!', 'success');
            fetchCmsAnnouncements();
        } else {
            window.showAdminToast('Failed to delete announcement', 'error');
        }
    } catch(e) {
        window.showAdminToast('Error deleting announcement', 'error');
    }
};

// --- SUB-TAB 3: CRAZIEST DEALS OF THE HOUR ---
function populateDealItemDropdowns(selectedName1, selectedName2) {
    const sel1 = document.getElementById('deal-item-1') || document.getElementById('deal-item1-select');
    const sel2 = document.getElementById('deal-item-2') || document.getElementById('deal-item2-select');
    if (!sel1 || !sel2) return;

    // Filter out existing craziest deals from item choices
    const items = (window.regularMenuItems || []).filter(item => {
        const cat = (item.category || '').toLowerCase();
        const n = (item.name || '').toLowerCase();
        return !cat.includes('craziest') && !item.isCraziestDeal;
    }).sort((a, b) => (a.category || '').localeCompare(b.category || '') || (a.name || '').localeCompare(b.name || ''));

    // Group by category
    const categories = {};
    items.forEach(item => {
        const cat = item.category || 'Dishes';
        if (!categories[cat]) categories[cat] = [];
        categories[cat].push(item);
    });

    let optionsHtml = '<option value="">-- Choose a Dish --</option>';
    for (const cat in categories) {
        optionsHtml += `<optgroup label="${cat}">`;
        categories[cat].forEach(item => {
            const price = Number(item.price || item.full || item.half || 0);
            optionsHtml += `<option value="${item._id || item.id}" data-name="${item.name.replace(/"/g, '&quot;')}" data-price="${price}">${item.name} — ₹${price}</option>`;
        });
        optionsHtml += `</optgroup>`;
    }

    sel1.innerHTML = optionsHtml;
    sel2.innerHTML = optionsHtml;

    // Smart auto-select matching dishes from note with Exact & Best Longest Substring Match
    function matchOption(selectEl, query) {
        if (!query || !query.trim()) return;
        const q = query.toLowerCase().replace(/[\(\)]/g, ' ').replace(/\s+/g, ' ').trim();
        
        let bestIndex = -1;
        let bestScore = 0;

        for (let i = 1; i < selectEl.options.length; i++) {
            const opt = selectEl.options[i];
            const rawOptName = (opt.getAttribute('data-name') || '').toLowerCase();
            const optName = rawOptName.replace(/[\(\)]/g, ' ').replace(/\s+/g, ' ').trim();
            if (!optName) continue;

            // 1. Exact match (highest priority)
            if (optName === q) {
                selectEl.selectedIndex = i;
                return;
            }

            // 2. Score by common words and length (prefer longer match: "veg fried rice" over "rice")
            let score = 0;
            if (q.includes(optName)) {
                score = optName.length * 10;
            } else if (optName.includes(q)) {
                score = q.length * 8;
            } else {
                const qWords = q.split(' ').filter(w => w.length > 2);
                const optWords = optName.split(' ').filter(w => w.length > 2);
                const common = qWords.filter(w => optWords.includes(w));
                if (common.length > 0) {
                    score = common.length * 5;
                }
            }

            if (score > bestScore) {
                bestScore = score;
                bestIndex = i;
            }
        }

        if (bestIndex > 0) {
            selectEl.selectedIndex = bestIndex;
        }
    }

    matchOption(sel1, selectedName1);
    matchOption(sel2, selectedName2);
}

window.updateDealPricePreviewBadge = function() {
    const origInput = document.getElementById('deal-orig-price');
    const priceInput = document.getElementById('deal-price');
    const origVal = Number(origInput?.value || 0);
    const priceVal = Number(priceInput?.value || 0);

    const sel1 = document.getElementById('deal-item-1') || document.getElementById('deal-item1-select');
    const sel2 = document.getElementById('deal-item-2') || document.getElementById('deal-item2-select');
    const opt1 = sel1 ? sel1.options[sel1.selectedIndex] : null;
    const opt2 = sel2 ? sel2.options[sel2.selectedIndex] : null;
    const price1 = Number(opt1 ? (opt1.getAttribute('data-price') || 0) : 0);
    const price2 = Number(opt2 ? (opt2.getAttribute('data-price') || 0) : 0);
    const baseFoodCost = price1 + price2;

    const baseEl = document.getElementById('deal-base-locked-price');
    if (baseEl) baseEl.textContent = `₹${baseFoodCost}`;

    const prevPriceEl = document.getElementById('preview-deal-price');
    const prevOrigEl = document.getElementById('preview-orig-price');
    const prevTagEl = document.getElementById('preview-discount-tag');
    const marginEl = document.getElementById('preview-margin-val');

    if (prevPriceEl) prevPriceEl.textContent = `₹${priceVal}`;
    if (prevOrigEl) {
        if (origVal > 0 && origVal > priceVal) {
            prevOrigEl.textContent = `₹${origVal}`;
            prevOrigEl.style.display = 'inline';
        } else {
            prevOrigEl.textContent = '';
            prevOrigEl.style.display = 'none';
        }
    }
    if (prevTagEl) {
        if (origVal > priceVal && origVal > 0) {
            const pct = Math.round(((origVal - priceVal) / origVal) * 100);
            prevTagEl.textContent = `${pct}% OFF`;
            prevTagEl.style.display = 'inline-block';
        } else {
            prevTagEl.style.display = 'none';
        }
    }
    if (marginEl) {
        const margin = priceVal - baseFoodCost;
        if (baseFoodCost > 0) {
            marginEl.textContent = `${margin >= 0 ? '+' : ''}₹${margin}`;
            marginEl.style.color = margin >= 0 ? '#38bdf8' : '#f87171';
        } else {
            marginEl.textContent = `₹0`;
            marginEl.style.color = '#94a3b8';
        }
    }
};

window.recalculateDealPrices = function(updateInputs = true) {
    const sel1 = document.getElementById('deal-item-1') || document.getElementById('deal-item1-select');
    const sel2 = document.getElementById('deal-item-2') || document.getElementById('deal-item2-select');
    if (!sel1 || !sel2) return;

    const opt1 = sel1.options[sel1.selectedIndex];
    const opt2 = sel2.options[sel2.selectedIndex];

    const price1 = Number(opt1 ? (opt1.getAttribute('data-price') || 0) : 0);
    const price2 = Number(opt2 ? (opt2.getAttribute('data-price') || 0) : 0);
    const name1 = opt1 ? (opt1.getAttribute('data-name') || '') : '';
    const name2 = opt2 ? (opt2.getAttribute('data-name') || '') : '';

    const baseFoodCost = price1 + price2;

    const baseEl = document.getElementById('deal-base-locked-price');
    if (baseEl) baseEl.textContent = `₹${baseFoodCost}`;

    // Suggested Profit Pricing
    const suggestedMRP = baseFoodCost > 0 ? Math.round((baseFoodCost * 1.30) / 10) * 10 : 0;
    const suggestedDealPrice = baseFoodCost > 0 ? Math.round((baseFoodCost * 1.10) / 10) * 10 : 0;

    const breakdownEl = document.getElementById('deal-calc-breakdown');
    const origPriceInput = document.getElementById('deal-orig-price');
    const priceInput = document.getElementById('deal-price');
    
    if (baseFoodCost > 0 && updateInputs) {
        if (origPriceInput && !origPriceInput.value) origPriceInput.value = suggestedMRP;
        if (priceInput && !priceInput.value) priceInput.value = suggestedDealPrice;
    }

    if (breakdownEl) {
        if (price1 > 0 && price2 > 0) {
            breakdownEl.innerHTML = `
                <div style="background:rgba(255,255,255,0.03); padding:8px 10px; border-radius:8px; border:1px solid rgba(255,255,255,0.06); line-height:1.5;">
                    <div>🍽️ <strong>Items:</strong> ${name1} (<span style="color:#fb923c;">₹${price1}</span>) + ${name2} (<span style="color:#fb923c;">₹${price2}</span>) = Base Value: <strong style="color:#fbbf24;">₹${baseFoodCost}</strong> (Locked)</div>
                    <div style="font-size:10.5px; color:#94a3b8; margin-top:2px;">
                        💡 Set custom <strong>Strikethrough MRP</strong> (e.g. ₹400) and <strong>Deal Price</strong> (e.g. ₹320) above.
                    </div>
                </div>
            `;
        } else if (price1 > 0) {
            breakdownEl.innerHTML = `<span style="color:#fb923c;">Dish 1:</span> ${name1} (₹${price1})`;
        } else if (price2 > 0) {
            breakdownEl.innerHTML = `<span style="color:#fb923c;">Dish 2:</span> ${name2} (₹${price2})`;
        } else {
            breakdownEl.innerHTML = '';
        }
    }

    if (updateInputs && (name1 || name2)) {
        const noteInput = document.getElementById('deal-note') || document.getElementById('deal-note-input');
        if (noteInput) {
            if (name1 && name2) {
                noteInput.value = `Includes: ${name1} + ${name2}`;
            } else if (name1) {
                noteInput.value = `Includes: ${name1}`;
            } else if (name2) {
                noteInput.value = `Includes: ${name2}`;
            }
        }
    }

    window.updateDealPricePreviewBadge();
};

async function fetchCmsDeals() {
    const container = document.getElementById('cms-deals-grid');
    if (!container) return;
    try {
        const res = await fetch(`${API_URL}/menu`);
        const menuItems = await res.json();
        
        window.regularMenuItems = menuItems || [];

        // Strict filter: ONLY real Craziest Deals
        adminDealsList = (menuItems || []).filter(item => {
            const cat = (item.category || '').toLowerCase();
            return cat === 'craziest deals of the hour' || cat.includes('craziest deal') || item.isCraziestDeal === true;
        });
        
        if (adminDealsList.length === 0) {
            container.innerHTML = `
                <div style="color:#94a3b8; grid-column:1/-1; background:#18181c; padding:32px; border-radius:16px; border:1px dashed rgba(255,255,255,0.15); text-align:center;">
                    <div style="font-size:2rem; margin-bottom:8px;">🔥</div>
                    <div style="font-size:1.1rem; font-weight:600; color:#fff; margin-bottom:6px;">No Craziest Deals active right now</div>
                    <div style="font-size:0.85rem; color:#64748b; margin-bottom:16px;">Click the button above to add custom hourly deals.</div>
                    <button class="btn btn-primary" onclick="openNewDealModal()" style="padding:8px 20px; border-radius:8px;">+ Add First Deal</button>
                </div>
            `;
            return;
        }

        container.innerHTML = adminDealsList.map(deal => `
            <div class="card" style="background:#18181c; border-radius:16px; overflow:hidden; border:1px solid rgba(249,115,22,0.25); padding:16px; display:flex; flex-direction:column; justify-content:space-between; box-shadow:0 10px 25px rgba(0,0,0,0.5);">
                <div>
                    <div style="position:relative; width:100%; aspect-ratio:16/9; margin-bottom:12px; border-radius:12px; overflow:hidden; background:#121215;">
                        <img src="${deal.image || 'images/logo.png'}" style="width:100%; height:100%; object-fit:cover;" onerror="this.onerror=null; this.src='images/logo.png'">
                        <div style="position:absolute; top:8px; left:8px; background:rgba(239,68,68,0.9); color:#fff; font-size:0.75rem; font-weight:800; padding:3px 8px; border-radius:6px; text-transform:uppercase;">
                            🔥 Live Deal
                        </div>
                    </div>
                    <h4 style="color:#fff; font-size:1.15rem; font-weight:700; margin-bottom:6px;">${deal.name}</h4>
                    <div style="color:#fb923c; font-size:0.85rem; line-height:1.4; margin-bottom:10px;">${deal.note || deal.description || 'Special Promotional Combo'}</div>
                    <div style="font-weight:bold; color:#4ade80; font-size:1.3rem; margin-bottom:14px; display:flex; align-items:center; gap:8px;">
                        <span>₹${deal.price}</span>
                        ${deal.originalPrice ? `<span style="color:#64748b; text-decoration:line-through; font-size:0.95rem;">₹${deal.originalPrice}</span>` : ''}
                        ${deal.originalPrice && deal.originalPrice > deal.price ? `<span style="background:rgba(34,197,94,0.15); color:#4ade80; font-size:11px; padding:2px 6px; border-radius:4px;">${Math.round(((deal.originalPrice - deal.price) / deal.originalPrice) * 100)}% OFF</span>` : ''}
                    </div>
                </div>
                <div style="display:flex; gap:8px;">
                    <button class="btn btn-primary" style="flex:1; padding:9px; font-weight:700; border-radius:8px; cursor:pointer;" onclick="window.openDealModal('${deal._id}')">✏️ Configure Deal</button>
                    <button class="btn btn-danger" style="padding:9px 14px; background:#ef4444; color:#fff; border:none; border-radius:8px; cursor:pointer; font-weight:bold;" onclick="window.deleteDealCms('${deal._id}')">🗑️</button>
                </div>
            </div>
        `).join('');
    } catch(e) {
        container.innerHTML = '<div style="color:#ef4444; padding:20px;">Failed to load deals from database.</div>';
    }
}

window.openNewDealModal = function() {
    const modal = document.getElementById('deal-modal');
    if (!modal) return;

    const titleEl = document.getElementById('deal-modal-title');
    if (titleEl) titleEl.textContent = '➕ Add Custom Craziest Deal';

    const idEl = document.getElementById('deal-id');
    if (idEl) idEl.value = '';

    const nameEl = document.getElementById('deal-name') || document.getElementById('deal-title-input');
    if (nameEl) nameEl.value = 'Custom Craziest Deal 🔥';

    const noteEl = document.getElementById('deal-note') || document.getElementById('deal-note-input');
    if (noteEl) noteEl.value = '';

    const priceEl = document.getElementById('deal-price');
    if (priceEl) priceEl.value = '';

    const origPriceEl = document.getElementById('deal-orig-price');
    if (origPriceEl) origPriceEl.value = '';

    const imgUrlEl = document.getElementById('deal-image-url') || document.getElementById('deal-image-input');
    if (imgUrlEl) imgUrlEl.value = '';

    const imgFileEl = document.getElementById('deal-image-file');
    if (imgFileEl) imgFileEl.value = '';

    populateDealItemDropdowns('', '');

    const preview = document.getElementById('deal-image-preview');
    if (preview) {
        preview.src = 'images/logo.png';
        preview.style.display = 'block';
    }

    window.updateDealPricePreviewBadge();

    modal.classList.add('active');
    modal.classList.remove('hidden');
    modal.style.display = 'flex';
};

window.openDealModal = async function(dealId) {
    let deal = adminDealsList.find(d => String(d._id) === String(dealId));
    if (!deal) return;

    const modal = document.getElementById('deal-modal');
    if (!modal) return;

    // Ensure menu items are loaded
    if (!window.regularMenuItems || window.regularMenuItems.length === 0) {
        try {
            const res = await fetch(`${API_URL}/menu`);
            window.regularMenuItems = await res.json();
        } catch(e) {}
    }

    const titleEl = document.getElementById('deal-modal-title');
    if (titleEl) titleEl.textContent = `🔥 Configure: ${deal.name}`;

    const idEl = document.getElementById('deal-id');
    if (idEl) idEl.value = deal._id;

    const nameEl = document.getElementById('deal-name') || document.getElementById('deal-title-input');
    if (nameEl) nameEl.value = deal.name;

    const noteEl = document.getElementById('deal-note') || document.getElementById('deal-note-input');
    if (noteEl) noteEl.value = deal.note || deal.description || '';

    const priceEl = document.getElementById('deal-price');
    if (priceEl) priceEl.value = deal.price;

    const origPriceEl = document.getElementById('deal-orig-price');
    if (origPriceEl) {
        origPriceEl.value = deal.originalPrice || '';
    }

    const imgUrlEl = document.getElementById('deal-image-url') || document.getElementById('deal-image-input');
    if (imgUrlEl) imgUrlEl.value = deal.image || '';

    const preview = document.getElementById('deal-image-preview');
    if (preview) {
        preview.src = deal.image || 'images/logo.png';
        preview.style.display = 'block';
    }

    // Split note if it contains "Includes: A + B"
    let part1 = '', part2 = '';
    const note = deal.note || deal.description || '';
    const cleanNote = note.replace(/^Includes:\s*/i, '');
    if (cleanNote.includes('+')) {
        const parts = cleanNote.split('+');
        part1 = parts[0].trim();
        part2 = parts[1].trim();
    }

    populateDealItemDropdowns(part1, part2);
    window.recalculateDealPrices(false);

    if (deal.originalPrice) {
        const origPriceEl = document.getElementById('deal-orig-price');
        if (origPriceEl) origPriceEl.value = deal.originalPrice;
    }
    if (deal.price) {
        const priceEl = document.getElementById('deal-price');
        if (priceEl) priceEl.value = deal.price;
    }
    window.updateDealPricePreviewBadge();

    modal.classList.add('active');
    modal.classList.remove('hidden');
    modal.style.display = 'flex';
};

window.closeDealModal = function() {
    const modal = document.getElementById('deal-modal');
    if (modal) {
        modal.classList.remove('active');
        modal.classList.add('hidden');
        modal.style.display = 'none';
    }
};

window.handleDealImageUpload = async function(event) {
    const file = event.target.files[0];
    if (!file) return;
    try {
        const webpData = await window.compressImageToWebP(file, 800, 0.82);
        const urlEl = document.getElementById('deal-image-url') || document.getElementById('deal-image-input');
        if (urlEl) urlEl.value = webpData;
        const preview = document.getElementById('deal-image-preview');
        if (preview) {
            preview.src = webpData;
            preview.style.display = 'block';
        }
    } catch(e) {
        console.error('Error compressing image to WebP:', e);
    }
};

window.isAutoShuffleDealsActive = true;

window.toggleAutoShuffleDeals = async function() {
    const authPin = sessionStorage.getItem('adminPin') || localStorage.getItem('adminPin') || '1234';
    window.isAutoShuffleDealsActive = !window.isAutoShuffleDealsActive;
    updateAutoShuffleButtonUI();

    try {
        const res = await fetch(`${API_URL}/settings/cloud`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'x-admin-pin': authPin,
                'x-pin': authPin
            },
            body: JSON.stringify({ autoShuffleDeals: window.isAutoShuffleDealsActive })
        });
        if (res.ok) {
            window.showAdminToast(
                window.isAutoShuffleDealsActive ? 'Auto-Shuffle Activated (ON) 🔄' : 'Auto-Shuffle Paused (OFF) ⏸️',
                'success'
            );
        } else {
            window.showAdminToast('Failed to update Auto-Shuffle setting', 'error');
        }
    } catch(e) {
        console.error('Error toggling auto shuffle:', e);
        window.showAdminToast('Error toggling Auto-Shuffle', 'error');
    }
};

function updateAutoShuffleButtonUI() {
    const btnText = document.getElementById('deal-shuffle-btn-text');
    const btn = btnText?.closest('button');
    if (!btnText) return;

    if (window.isAutoShuffleDealsActive) {
        btnText.innerHTML = '🔄 Auto-Shuffle: ON';
        if (btn) {
            btn.style.background = 'rgba(34, 197, 94, 0.15)';
            btn.style.borderColor = '#22c55e';
            btn.style.color = '#4ade80';
        }
    } else {
        btnText.innerHTML = '⏸️ Auto-Shuffle: OFF';
        if (btn) {
            btn.style.background = 'rgba(239, 68, 68, 0.15)';
            btn.style.borderColor = '#ef4444';
            btn.style.color = '#f87171';
        }
    }
}

window.saveDealCms = async function(event) {
    if (event) event.preventDefault();
    const authPin = sessionStorage.getItem('adminPin') || localStorage.getItem('adminPin') || '1234';
    const id = document.getElementById('deal-id')?.value || '';
    const name = (document.getElementById('deal-name') || document.getElementById('deal-title-input'))?.value || '';
    const note = (document.getElementById('deal-note') || document.getElementById('deal-note-input'))?.value || '';
    const price = Number((document.getElementById('deal-price') || document.getElementById('deal-price-input'))?.value) || 0;
    const origPriceInput = document.getElementById('deal-orig-price') || document.getElementById('deal-origprice-input');
    const originalPrice = origPriceInput ? (Number(origPriceInput.value || origPriceInput.textContent?.replace(/[^\d]/g, '')) || undefined) : undefined;
    const image = (document.getElementById('deal-image-url') || document.getElementById('deal-image-input'))?.value || 'images/logo.png';

    const payload = {
        name,
        category: 'Craziest Deals of the Hour',
        isCombo: true,
        isCraziestDeal: true,
        note,
        description: note,
        price,
        originalPrice,
        image,
        isAvailable: true
    };

    const submitBtn = event?.submitter || document.querySelector('#deal-modal button[type="submit"]') || null;
    try {
        if (id) {
            await apiCallWithProgress(`/menu/${id}`, 'PUT', payload, { label: 'Updating Deal Combo...', buttonEl: submitBtn });
        } else {
            await apiCallWithProgress('/menu', 'POST', payload, { label: 'Uploading Deal Combo...', buttonEl: submitBtn });
        }
        window.showAdminToast(id ? 'Deal combo saved successfully!' : 'New Deal added successfully!', 'success');
        window.closeDealModal();
        fetchCmsDeals();
    } catch(e) {
        window.showAdminToast(e.message || 'Error saving deal', 'error');
    }
};

window.deleteDealCms = async function(dealId) {
    if (!confirm('Are you sure you want to remove this deal from Craziest Deals?')) return;
    const authPin = sessionStorage.getItem('adminPin') || localStorage.getItem('adminPin') || '1234';
    try {
        const res = await fetch(`${API_URL}/menu/${dealId}`, {
            method: 'DELETE',
            headers: {
                'Content-Type': 'application/json',
                'x-admin-pin': authPin,
                'x-pin': authPin
            }
        });
        if (res.ok) {
            window.showAdminToast('Deal removed successfully', 'success');
            fetchCmsDeals();
        } else {
            window.showAdminToast('Failed to delete deal', 'error');
        }
    } catch(e) {
        window.showAdminToast('Error deleting deal', 'error');
    }
};

// ==========================================
// INTERACTIVE IMAGE PREVIEW CARD (NO-CROP, DOWNLOAD, CHANGE, REMOVE)
// ==========================================
window.renderImagePreviewCard = function(containerId, imageUrl, uploadInputId, removeCallbackName, filename = 'image.png') {
    const container = document.getElementById(containerId);
    if (!container) return;

    if (imageUrl && imageUrl.trim() !== '') {
        container.innerHTML = `
            <div class="interactive-image-preview-card">
                <div class="preview-img-box">
                    <img src="${imageUrl}" class="preview-natural-img" alt="Preview Image" onerror="this.onerror=null; this.src='images/logo.png'">
                </div>
                <div class="preview-actions-bar">
                    <a href="${imageUrl}" download="${filename}" class="btn btn-xs btn-outline" target="_blank" title="Download Full Quality Image">
                        📥 Download
                    </a>
                    <button type="button" class="btn btn-xs btn-secondary" onclick="document.getElementById('${uploadInputId}').click()">
                        🔄 Change / Upload
                    </button>
                    <button type="button" class="btn btn-xs btn-danger" onclick="window.${removeCallbackName}()">
                        🗑️ Remove
                    </button>
                </div>
            </div>
        `;
    } else {
        container.innerHTML = `
            <div class="empty-image-upload-box" onclick="document.getElementById('${uploadInputId}').click()">
                <div style="font-size:28px; margin-bottom:6px;">🖼️</div>
                <div style="font-size:13px; font-weight:700; color:#fff;">Click to Upload Image</div>
                <div style="font-size:11px; color:var(--text-dim); margin-top:2px;">Auto-compressed to clean WebP</div>
            </div>
        `;
    }
};

let currentLogoImageBase64 = '';
let currentHeroImageBase64 = '';
let currentAboutImageBase64 = '';

window.handleLogoImageChange = async function(e) {
    const file = e.target.files[0];
    if (!file) return;
    try {
        currentLogoImageBase64 = await window.compressImageToWebP(file, 400, 0.9);
        const img = document.getElementById('logo-preview-img');
        if (img) img.src = currentLogoImageBase64;
    } catch(err) {
        console.error('Error compressing logo:', err);
    }
};

window.handleHeroImageChange = async function(e) {
    const file = e.target.files[0];
    if (!file) return;
    try {
        currentHeroImageBase64 = await window.compressImageToWebP(file, 1000, 0.85);
        const img = document.getElementById('hero-preview-img');
        if (img) img.src = currentHeroImageBase64;
    } catch(err) {
        console.error('Error compressing hero image:', err);
    }
};

window.handleAboutImageChange = async function(e) {
    const file = e.target.files[0];
    if (!file) return;
    try {
        currentAboutImageBase64 = await window.compressImageToWebP(file, 1000, 0.85);
        const img = document.getElementById('about-image-preview');
        if (img) img.innerHTML = `<img src="${currentAboutImageBase64}" style="max-height:80px; max-width:100%; object-fit:contain;">`;
    } catch(err) {
        console.error('Error compressing about image:', err);
    }
};

window.loadHeroCmsSettings = async function() {
    try {
        const res = await fetch(`${API_URL}/settings`);
        if (!res.ok) return;
        const docs = await res.json();
        const doc = (Array.isArray(docs) ? (docs.find(d => d.storeId === 'cloud') || docs[0]) : docs) || {};

        const setVal = (id, val) => {
            const el = document.getElementById(id);
            if (el && val !== undefined && val !== null) el.value = val;
        };

        setVal('hero-badge', doc.heroBadgeText !== undefined ? doc.heroBadgeText : (doc.heroTagline || '#1 Food'));
        setVal('hero-title', doc.heroTitle !== undefined ? doc.heroTitle : 'Delicious Food Made with Love ♡');
        setVal('hero-desc', doc.heroDesc !== undefined ? doc.heroDesc : '');
        setVal('about-badge', doc.aboutTagline !== undefined ? doc.aboutTagline : 'About Us');
        setVal('about-heading', doc.aboutHeading !== undefined ? doc.aboutHeading : 'We Serve Happiness');
        setVal('about-p1', doc.aboutStoryText !== undefined ? doc.aboutStoryText : '');
        setVal('about-p2', doc.aboutStorySubtitle !== undefined ? doc.aboutStorySubtitle : '');
        setVal('about-experience', doc.statText !== undefined ? doc.statText : '');

        // Perks
        setVal('perk1-title', doc.perk1Title !== undefined ? doc.perk1Title : '100% Coal Roasted');
        setVal('perk1-desc', doc.perk1Text !== undefined ? doc.perk1Text : '');
        setVal('perk2-title', doc.perk2Title || 'Pure Desi Ghee');
        setVal('perk2-desc', doc.perk2Text || 'Dipped in pure aromatic desi ghee for unforgettable indulgence.');
        setVal('perk3-title', doc.perk3Title || 'Super Fast Delivery');
        setVal('perk3-desc', doc.perk3Text || 'Dispatched steaming hot straight from our Barbil kitchen.');
        setVal('perk4-title', doc.perk4Title || 'Hygiene First');
        setVal('perk4-desc', doc.perk4Text || 'Prepared with strict FSSAI certified sanitary standards.');

        // Dabba Meal Subscription
        setVal('dabba-veg-title', doc.dabbaVegTitle || 'Desi Veg Dabba');
        setVal('dabba-veg-sub', doc.dabbaVegSubtitle || 'Pure vegetarian. Best value for daily regulars.');
        setVal('dabba-veg-weekly-old', doc.dabbaVegWeeklyOldPrice || '₹1,500');
        setVal('dabba-veg-weekly-new', doc.dabbaVegWeeklyNewPrice || '₹1,200');
        setVal('dabba-veg-monthly-old', doc.dabbaVegMonthlyOldPrice || '₹6,000');
        setVal('dabba-veg-monthly-new', doc.dabbaVegMonthlyNewPrice || '₹5,500');

        setVal('dabba-nonveg-title', doc.dabbaNonvegTitle || 'Desi Feast Dabba');
        setVal('dabba-nonveg-sub', doc.dabbaNonvegSubtitle || '4 days veg + 3 days non-veg (Wed, Fri, Sun).');
        setVal('dabba-nonveg-weekly-old', doc.dabbaNonvegWeeklyOldPrice || '₹2,000');
        setVal('dabba-nonveg-weekly-new', doc.dabbaNonvegWeeklyNewPrice || '₹1,500');
        setVal('dabba-nonveg-monthly-old', doc.dabbaNonvegMonthlyOldPrice || '₹7,500');
        setVal('dabba-nonveg-monthly-new', doc.dabbaNonvegMonthlyNewPrice || '₹6,500');

        if (doc.logoImage && document.getElementById('logo-preview-img')) {
            document.getElementById('logo-preview-img').src = doc.logoImage;
        }
        if (doc.heroImage && document.getElementById('hero-preview-img')) {
            document.getElementById('hero-preview-img').src = doc.heroImage;
        }
        if (doc.aboutImage && document.getElementById('about-preview-img')) {
            document.getElementById('about-preview-img').src = doc.aboutImage;
        }
    } catch(e) {
        console.warn('Error loading hero cms settings:', e);
    }
};

window.saveHeroCms = async function(event) {
    if (event && event.preventDefault) event.preventDefault();
    const getVal = (id) => document.getElementById(id)?.value || '';

    const payload = {
        heroBadgeText: getVal('hero-badge'),
        heroTitle: getVal('hero-title'),
        heroDesc: getVal('hero-desc'),
        aboutTagline: getVal('about-badge'),
        aboutHeading: getVal('about-heading'),
        aboutStoryText: getVal('about-p1'),
        aboutStorySubtitle: getVal('about-p2'),
        statText: getVal('about-experience'),
        perk1Title: getVal('perk1-title'),
        perk1Text: getVal('perk1-desc'),
        perk2Title: getVal('perk2-title'),
        perk2Text: getVal('perk2-desc'),
        perk3Title: getVal('perk3-title'),
        perk3Text: getVal('perk3-desc'),
        perk4Title: getVal('perk4-title'),
        perk4Text: getVal('perk4-desc'),
        dabbaVegTitle: getVal('dabba-veg-title'),
        dabbaVegSubtitle: getVal('dabba-veg-sub'),
        dabbaVegWeeklyOldPrice: getVal('dabba-veg-weekly-old'),
        dabbaVegWeeklyNewPrice: getVal('dabba-veg-weekly-new'),
        dabbaVegMonthlyOldPrice: getVal('dabba-veg-monthly-old'),
        dabbaVegMonthlyNewPrice: getVal('dabba-veg-monthly-new'),
        dabbaNonvegTitle: getVal('dabba-nonveg-title'),
        dabbaNonvegSubtitle: getVal('dabba-nonveg-sub'),
        dabbaNonvegWeeklyOldPrice: getVal('dabba-nonveg-weekly-old'),
        dabbaNonvegWeeklyNewPrice: getVal('dabba-nonveg-weekly-new'),
        dabbaNonvegMonthlyOldPrice: getVal('dabba-nonveg-monthly-old'),
        dabbaNonvegMonthlyNewPrice: getVal('dabba-nonveg-monthly-new')
    };

    if (currentLogoImageBase64) payload.logoImage = currentLogoImageBase64;
    if (currentHeroImageBase64) payload.heroImage = currentHeroImageBase64;
    if (currentAboutImageBase64) payload.aboutImage = currentAboutImageBase64;

    const submitBtn = event?.submitter || document.querySelector('button[onclick*="saveHeroCms"]') || null;
    try {
        await apiCallWithProgress('/settings/cloud', 'PUT', payload, { label: 'Uploading Website CMS & Images...', buttonEl: submitBtn });
        window.showAdminToast('Website CMS Content, Dabba Plans & Images saved successfully!', 'success');
        currentLogoImageBase64 = '';
        currentHeroImageBase64 = '';
        currentAboutImageBase64 = '';
        loadHeroCmsSettings();
    } catch(e) {
        window.showAdminToast(e.message || 'Error saving Hero CMS settings', 'error');
    }
};

// ==========================================================================
// MEDIA ASSET LIBRARY (Live Supabase Assets)
// ==========================================================================
window.allMediaAssets = [
    // Brand & General
    { name: "Brand Logo (Official)", path: "/api/assets/general/logo.png", category: "gallery", desc: "Main brand badge & header icon" },
    { name: "Hero Showcase Banner", path: "/api/assets/general/hero-banner.png", category: "banner", desc: "Customer hero graphic plate" },
    { name: "Hero Dark Background", path: "/api/assets/general/hero-bg.jpg", category: "banner", desc: "Atmospheric hero backdrop" },
    { name: "About Story Showcase", path: "/api/assets/general/about-img.webp", category: "gallery", desc: "Authentic cloud kitchen story" },
    { name: "UPI QR Payment Code", path: "/api/assets/general/upi-qr.jpeg", category: "gallery", desc: "Direct payment QR code" },
    { name: "Favicon Badge", path: "/api/assets/general/favicon.png", category: "gallery", desc: "Browser tab icon" },

    // Announcements
    { name: "Grand Outlet Opening Banner", path: "/api/assets/announcements/banners/special-offer-5.webp", category: "banner", desc: "100% Pure Veg Outlet Banner" },
    { name: "Special Offer Banner 1", path: "/api/assets/announcements/banners/special-offer-1.webp", category: "banner", desc: "Special offer promotional banner" },
    { name: "Special Offer Banner 2", path: "/api/assets/announcements/banners/special-offer-2.webp", category: "banner", desc: "Combo meals promotional banner" },

    // Social Presence Reels
    { name: "Instagram Reel Cover 1", path: "/api/assets/reels/thumbnails/reel1.png", category: "social", desc: "Customer tasting review reel" },
    { name: "Instagram Reel Cover 2", path: "/api/assets/reels/thumbnails/reel2.png", category: "social", desc: "Kitchen making of litti chokha" },
    { name: "Instagram Reel Cover 3", path: "/api/assets/reels/thumbnails/reel3.png", category: "social", desc: "Barbil foodies meetup reel" },
    { name: "Instagram Reel Cover 4", path: "/api/assets/reels/thumbnails/reel4.png", category: "social", desc: "Packaging & cloud dispatch reel" },
    { name: "Instagram Reel Cover 5", path: "/api/assets/reels/thumbnails/reel5.png", category: "social", desc: "Happy customer smiles reel" },
    { name: "Instagram Reel Cover 6", path: "/api/assets/reels/thumbnails/reel6.png", category: "social", desc: "Weekend family feast reel" },

    // Star Specials & Dishes
    { name: "Authentic Bihari Litti Chokha", path: "/api/assets/menu/star-special/authentic-bihari-litti-chokha.webp", category: "menu", desc: "Signature wood-fired litti plate" },
    { name: "Desi Veg Swag Meal", path: "/api/assets/menu/star-special/a1-swag-combo-veg.webp", category: "menu", desc: "Special veg combo plate" },
    { name: "Videshi Non-Veg Swag Meal", path: "/api/assets/menu/star-special/a1-swag-combo-non-veg.webp", category: "menu", desc: "Special non-veg combo plate" },
    { name: "Patna Style Chick-A-Litti Delight", path: "/api/assets/menu/star-special/desi-delight-chick-a-litti.webp", category: "menu", desc: "Chicken curry with wood-fired litti" },
    { name: "Masterchef Ka Thecha Tadka Chowmein", path: "/api/assets/menu/star-special/masterchef-special-thecha-chowmein-full.webp", category: "menu", desc: "Spicy thecha tossed chowmein" },
    { name: "Mumbai Street Style Vada Pav", path: "/api/assets/menu/star-special/mumbai-street-vada-pav.webp", category: "menu", desc: "Authentic Mumbai style vada pav" },

    // Dining Gallery
    { name: "Dining Gallery 1", path: "/api/assets/general/gallery-1.jpg", category: "gallery", desc: "Fresh hot served dishes" },
    { name: "Dining Gallery 2", path: "/api/assets/general/gallery-2.webp", category: "gallery", desc: "Spiced condiments & chutney" },
    { name: "Dining Gallery 3", path: "/api/assets/general/gallery-3.jpg", category: "gallery", desc: "Clay oven roasting showcase" },
    { name: "Dining Gallery 4", path: "/api/assets/general/gallery-4.jpg", category: "gallery", desc: "Cloud kitchen packing station" },
    { name: "Dining Gallery 5", path: "/api/assets/general/gallery-5.webp", category: "gallery", desc: "Crispy snack delights" }
];

window.currentMediaFilter = 'all';

window.renderMediaLibrary = function(filterCategory = 'all') {
    const grid = document.getElementById('media-library-grid');
    if (!grid) return;

    window.currentMediaFilter = filterCategory;
    const items = filterCategory === 'all' 
        ? window.allMediaAssets 
        : window.allMediaAssets.filter(item => item.category === filterCategory);

    const statEl = document.getElementById('module-media-stat');
    if (statEl) statEl.textContent = `${window.allMediaAssets.length} Media Assets`;

    grid.innerHTML = items.map(item => `
        <div class="banner-preview-card" style="background:var(--bg-surface); border:1px solid var(--border-card); border-radius:var(--radius-md); padding:12px; display:flex; flex-direction:column; gap:10px; transition:all 0.2s;">
            <div style="position:relative; width:100%; height:140px; border-radius:var(--radius-sm); overflow:hidden; background:#0b0d11; display:flex; align-items:center; justify-content:center;">
                <img src="${item.path}" alt="${item.name}" style="max-width:100%; max-height:100%; object-fit:contain;" onerror="this.src='images/logo.png'">
                <span style="position:absolute; top:8px; left:8px; background:rgba(0,0,0,0.75); backdrop-filter:blur(4px); color:#fff; font-size:10px; font-weight:700; padding:2px 8px; border-radius:12px; text-transform:uppercase;">
                    ${item.category}
                </span>
            </div>
            <div>
                <div style="font-size:13px; font-weight:800; color:#fff; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${item.name}">${item.name}</div>
                <div style="font-size:11px; color:var(--text-dim); margin-top:2px;">${item.desc}</div>
                <div style="font-size:11px; color:var(--brand-gold); font-family:monospace; margin-top:4px;">${item.path}</div>
            </div>
            <div style="display:flex; gap:8px; margin-top:auto;">
                <button type="button" class="btn btn-sm btn-secondary" style="flex:1; font-size:11.5px; padding:6px 8px;" onclick="copyMediaPath('${item.path}')">
                    📋 Copy Path
                </button>
                <a href="${item.path}" target="_blank" class="btn btn-sm btn-outline" style="font-size:11.5px; padding:6px 10px;" title="View Full Image">
                    👁️
                </a>
            </div>
        </div>
    `).join('');
};

window.filterMediaLibrary = function(cat, btn) {
    document.querySelectorAll('#media-category-filters .media-filter-btn').forEach(b => {
        b.classList.remove('btn-primary', 'active');
        b.classList.add('btn-secondary');
    });
    if (btn) {
        btn.classList.remove('btn-secondary');
        btn.classList.add('btn-primary', 'active');
    }
    window.renderMediaLibrary(cat);
};

window.copyMediaPath = function(path) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(path).then(() => {
            window.showAdminToast(`Copied "${path}" to clipboard!`, 'success', 'Path Copied');
        }).catch(() => {
            prompt('Copy image path:', path);
        });
    } else {
        prompt('Copy image path:', path);
    }
};

window.saveDeliveryPricing = async function() {
    const authPin = sessionStorage.getItem('adminPin') || localStorage.getItem('adminPin') || '1234';
    const rate = Number(document.getElementById('setting-delivery-rate-km')?.value) || 30;
    const estTime = document.getElementById('setting-delivery-est-time')?.value || '25-35 mins';

    try {
        await apiCallWithProgress('/settings/cloud', 'PUT', {
            deliveryRateKm: rate,
            deliveryRate: rate,
            deliveryEstTime: estTime
        }, { label: 'Saving Delivery Pricing...' });
        window.showAdminToast(`✅ Delivery rate saved: ₹${rate} / KM`, 'success', 'Delivery Pricing Updated');
        loadStoreSettings();
    } catch(e) {
        window.showAdminToast(e.message || 'Error saving delivery pricing', 'error');
    }
};

// ==========================================================================
// SEO & GOOGLE SEARCH META TAGS CONTROLLER
// ==========================================================================
window.loadSeoSettings = async function() {
    try {
        const settings = await apiCall('/settings');
        if (!settings || !Array.isArray(settings) || settings.length === 0) return;
        const cloud = settings.find(s => s.storeId === 'cloud') || settings[0];
        
        const titleEl = document.getElementById('seo-input-title');
        const descEl = document.getElementById('seo-input-desc');
        const keywordsEl = document.getElementById('seo-input-keywords');
        
        if (titleEl) titleEl.value = cloud.seoTitle || "Littiwale Barbil | Best Cloud Kitchen & Restaurant — Litti Chokha, Biryani, Thalis & Mutton";
        if (descEl) descEl.value = cloud.seoDescription || "Order online from Littiwale Barbil Cloud Kitchen & Restaurant: Authentic Bihari Litti Chokha, Chicken Dum Biryani, Veg Biryani, Champaran Mutton, Veg & Non-Veg Thalis, Momos, Pizza & Desserts. Fast delivery across Barbil (11 AM–10:30 PM).";
        if (keywordsEl) keywordsEl.value = cloud.seoKeywords || "littiwale, litti wale, littiwale barbil, best restaurant in barbil, cloud kitchen barbil, cloud kitchen near me, best food in barbil, biryani in barbil, chicken dum biryani barbil, veg biryani barbil, mutton champaran barbil, mutton thali barbil, veg thali barbil, chicken thali barbil, litti chokha barbil, online food delivery barbil, tiffin service barbil, catering barbil, punjabi para barbil, matkambeda, thakurani, joda";

        window.updateSeoPreview();
    } catch(e) {
        console.error('Error loading SEO settings:', e);
    }
};

window.updateSeoPreview = function() {
    const titleVal = document.getElementById('seo-input-title')?.value || "Littiwale Barbil | Authentic Litti Chokha, Thalis & Best Cloud Kitchen in Barbil";
    const descVal = document.getElementById('seo-input-desc')?.value || "Order authentic wood-fired Litti Chokha, North & South Indian Thalis, Veg & Non-Veg meals online from Littiwale - Barbil's premier cloud kitchen. Fast delivery in Barbil.";

    const previewTitle = document.getElementById('seo-preview-title');
    const previewDesc = document.getElementById('seo-preview-desc');
    const titleCount = document.getElementById('seo-title-count');
    const descCount = document.getElementById('seo-desc-count');

    if (previewTitle) previewTitle.textContent = titleVal;
    if (previewDesc) previewDesc.textContent = descVal;
    if (titleCount) titleCount.textContent = `${titleVal.length} / 75 chars`;
    if (descCount) descCount.textContent = `${descVal.length} / 200 chars`;
};

window.saveSeoSettings = async function(event) {
    if (event && event.preventDefault) event.preventDefault();

    const authPin = sessionStorage.getItem('adminPin') || localStorage.getItem('adminPin') || '1234';
    const payload = {
        seoTitle: document.getElementById('seo-input-title')?.value,
        seoDescription: document.getElementById('seo-input-desc')?.value,
        seoKeywords: document.getElementById('seo-input-keywords')?.value
    };

    const submitBtn = event?.submitter || document.querySelector('button[onclick*="saveSeoSettings"]') || null;
    try {
        await apiCallWithProgress('/settings/cloud', 'PUT', payload, { label: 'Saving SEO Meta Tags...', buttonEl: submitBtn });
        window.showAdminToast('✅ SEO Meta Tags saved & live on Google crawler endpoint!', 'success');
        window.loadSeoSettings();
    } catch(e) {
        window.showAdminToast(e.message || 'Error saving SEO Meta Tags', 'error');
    }
};

window.resetSeoDefaults = function() {
    if (document.getElementById('seo-input-title')) document.getElementById('seo-input-title').value = "Littiwale Barbil | Best Cloud Kitchen & Restaurant — Litti Chokha, Biryani, Thalis & Mutton";
    if (document.getElementById('seo-input-desc')) document.getElementById('seo-input-desc').value = "Order online from Littiwale Barbil Cloud Kitchen & Restaurant: Authentic Bihari Litti Chokha, Chicken Dum Biryani, Veg Biryani, Champaran Mutton, Veg & Non-Veg Thalis, Momos, Pizza & Desserts. Fast delivery across Barbil (11 AM–10:30 PM).";
    if (document.getElementById('seo-input-keywords')) document.getElementById('seo-input-keywords').value = "littiwale, litti wale, littiwale barbil, best restaurant in barbil, cloud kitchen barbil, cloud kitchen near me, best food in barbil, biryani in barbil, chicken dum biryani barbil, veg biryani barbil, mutton champaran barbil, mutton thali barbil, veg thali barbil, chicken thali barbil, litti chokha barbil, online food delivery barbil, tiffin service barbil, catering barbil, punjabi para barbil, matkambeda, thakurani, joda";
    window.updateSeoPreview();
    window.showAdminToast('SEO fields reset to recommended high-ranking defaults.', 'info');
};

// ==========================================================================
// ORDER CONFIRMATION & WHATSAPP CUSTOMER MESSAGING
// ==========================================================================
window.openOrderConfirmModal = function(orderId) {
    const order = (window.cachedOrders || []).find(o => String(o._id) === String(orderId) || String(o._id).slice(-6).toUpperCase() === String(orderId).toUpperCase());
    if (!order) {
        window.showAdminToast('Order not found', 'error');
        return;
    }

    window.currentSelectedOrder = order;

    const shortId = order._id ? String(order._id).slice(-6).toUpperCase() : 'LW-ORD';
    const modalTitle = document.getElementById('order-modal-title');
    if (modalTitle) modalTitle.innerHTML = `<span>🛍️</span> <span>Order #${shortId} Confirmation</span>`;

    const custNameEl = document.getElementById('ord-modal-cust-name');
    const custPhoneEl = document.getElementById('ord-modal-cust-phone');
    const custWhatsappWrap = document.getElementById('ord-modal-whatsapp-wrap');
    const custWhatsappEl = document.getElementById('ord-modal-cust-whatsapp');
    const custAddrEl = document.getElementById('ord-modal-cust-address');
    const ordTypeEl = document.getElementById('ord-modal-order-type');
    const statusBadgeEl = document.getElementById('ord-modal-status-badge');
    const delChargeEl = document.getElementById('ord-modal-del-charge');
    const discountEl = document.getElementById('ord-modal-discount');
    const discountReasonEl = document.getElementById('ord-modal-discount-reason');
    const delLockBadge = document.getElementById('ord-modal-del-lock-badge');
    const dispatchBtn = document.getElementById('ord-modal-btn-dispatch');
    const estLabel = document.getElementById('ord-modal-est-label');
    const estTimeMinEl = document.getElementById('ord-modal-est-time-min');
    const estTimeMaxEl = document.getElementById('ord-modal-est-time-max');

    if (custNameEl) custNameEl.textContent = order.customerName || 'Customer';
    if (custPhoneEl) custPhoneEl.textContent = order.customerPhone || 'N/A';
    
    // WhatsApp Phone Indicator
    if (order.whatsappPhone && order.whatsappPhone !== order.customerPhone) {
        if (custWhatsappWrap) custWhatsappWrap.style.display = 'block';
        if (custWhatsappEl) custWhatsappEl.textContent = order.whatsappPhone;
    } else {
        if (custWhatsappWrap) custWhatsappWrap.style.display = 'none';
    }

    const isTakeaway = ['takeaway', 'pickup'].includes(String(order.orderType || '').toLowerCase());
    if (custAddrEl) custAddrEl.textContent = isTakeaway ? '🛍️ Self Pickup: Littiwale Cloud Kitchen, Barbil' : (order.deliveryAddress || 'Not Provided');
    if (ordTypeEl) ordTypeEl.textContent = isTakeaway ? '🛍️ Takeaway (Self Pickup)' : '🛵 Home Delivery';
    
    if (statusBadgeEl) {
        statusBadgeEl.className = `badge ${order.status === 'delivered' ? 'badge-open' : (order.status === 'cancelled' ? 'badge-closed' : 'badge-new')}`;
        statusBadgeEl.textContent = window.getAdminOrderStatusLabel(order);
    }

    const isPending = (order.status || 'pending').toLowerCase() === 'pending';
    if (discountEl) {
        discountEl.value = Number(order.discount || 0);
        discountEl.disabled = !isPending;
    }
    if (discountReasonEl) {
        discountReasonEl.value = order.discountReason || '';
        discountReasonEl.disabled = !isPending;
    }

    const acceptPaymentPanel = document.getElementById('ord-accept-payment-panel');
    if (acceptPaymentPanel) {
        acceptPaymentPanel.style.display = isPending ? 'block' : 'none';
        window.initializeAcceptPaymentChoices(order, 'ord-accept-payment-panel');
    }

    // Handle Takeaway Delivery Charge Lock & Confirmed Status Locking
    if (delChargeEl) {
        if (isTakeaway) {
            delChargeEl.value = 0;
            delChargeEl.disabled = true;
            delChargeEl.style.opacity = '0.6';
            delChargeEl.style.cursor = 'not-allowed';
            if (delLockBadge) {
                delLockBadge.style.display = 'inline-block';
                delLockBadge.textContent = 'Takeaway Free';
            }
            if (dispatchBtn) dispatchBtn.innerHTML = '🛍️ Ready for Pickup';
            if (estLabel) estLabel.textContent = 'Estimated Prep / Pickup Time';
            if (estTimeMinEl && estTimeMaxEl) {
                const range = window.parseEstimatedTimeRange(order.estimatedTime, true);
                estTimeMinEl.value = range.min;
                estTimeMaxEl.value = range.max;
                estTimeMinEl.disabled = !isPending;
                estTimeMaxEl.disabled = !isPending;
            }
        } else {
            const currentDel = order.deliveryCharge !== undefined ? order.deliveryCharge : 30;
            delChargeEl.value = currentDel;
            delChargeEl.disabled = !isPending;
            delChargeEl.style.opacity = isPending ? '1' : '0.7';
            delChargeEl.style.cursor = isPending ? 'text' : 'not-allowed';
            if (delLockBadge) {
                delLockBadge.style.display = isPending ? 'none' : 'inline-block';
                delLockBadge.textContent = 'Confirmed (Locked)';
            }
            if (dispatchBtn) dispatchBtn.innerHTML = '📦 Out for Delivery';
            if (estLabel) estLabel.textContent = 'Estimated Delivery Time';
            if (estTimeMinEl && estTimeMaxEl) {
                const range = window.parseEstimatedTimeRange(order.estimatedTime, false);
                estTimeMinEl.value = range.min;
                estTimeMaxEl.value = range.max;
                estTimeMinEl.disabled = !isPending;
                estTimeMaxEl.disabled = !isPending;
            }
        }
    }

    // Render items list
    const itemsListEl = document.getElementById('ord-modal-items-list');
    const itemsCountEl = document.getElementById('ord-modal-items-count');
    const items = order.items || [];
    if (itemsCountEl) itemsCountEl.textContent = `${items.length} items`;
    if (itemsListEl) {
        if (items.length === 0) {
            itemsListEl.innerHTML = '<div style="color:var(--text-muted); font-size:12px;">Custom Order Items</div>';
        } else {
            itemsListEl.innerHTML = items.map(it => window.formatAdminOrderItemRow(it)).join('');
        }
    }

    // Render Dynamic Action Buttons Based on Status
    const actionBtnsContainer = document.getElementById('ord-modal-action-buttons');
    if (actionBtnsContainer) {
        const rawPhone = (order.customerPhone || '').replace(/\D/g, '').slice(-10);
        const status = (order.status || 'pending').toLowerCase();
        
        let buttonsHtml = `
            <button type="button" class="btn btn-secondary" style="background:rgba(16, 185, 129, 0.15); border:1.5px solid rgba(16, 185, 129, 0.4); color:#10b981; font-weight:800; font-size:13px; padding:10px; display:flex; align-items:center; justify-content:center; gap:8px;" onclick="window.openA4InvoiceModal(window.currentSelectedOrder)">
                <span>📄 View & Print Official Bill (A4 PDF)</span>
            </button>
        `;

        if (status === 'pending') {
            buttonsHtml += `
                <button type="button" class="btn btn-primary" style="background:#25d366; color:#000; font-weight:900; font-size:14px; padding:12px; display:flex; align-items:center; justify-content:center; gap:8px;" onclick="confirmOrderAndWhatsApp()">
                    <span>💬 Confirm Order & Send WhatsApp Reply</span>
                </button>
                <button type="button" class="btn btn-outline" style="border-color:#ef4444; color:#ef4444; font-size:12.5px; padding:10px; font-weight:700; display:flex; align-items:center; justify-content:center; gap:6px;" onclick="cancelOrderPrompt()">
                    <span>✕ Reject / Cancel Order</span>
                </button>
            `;
        } else if (status === 'accepted' || status === 'confirmed') {
            buttonsHtml += `
                <button type="button" class="btn btn-primary" style="${isTakeaway ? 'display:none;' : 'background:linear-gradient(135deg, #3b82f6, #2563eb); color:#fff; font-weight:900; font-size:14px; padding:12px; display:flex; align-items:center; justify-content:center; gap:8px;'}" onclick="openDispatchModal()">
                    <span>🛵 ${order.deliveryBoy?.name ? 'Change Delivery Boy' : 'Assign Delivery Boy'}</span>
                </button>
                <button type="button" class="btn btn-primary" style="background:linear-gradient(135deg, #10b981, #059669); color:#fff; font-weight:900; font-size:14px; padding:12px; display:flex; align-items:center; justify-content:center; gap:8px;" onclick="${isTakeaway ? `window.markTakeawayReady('${order._id}')` : `markOrderDispatched('${order._id}')`}">
                    <span>${isTakeaway ? '🛍️ Mark Ready for Pickup' : '📦 Mark Out for Delivery (Dispatch)'}</span>
                </button>
                <div style="display:flex; gap:10px;">
                    <button type="button" class="btn btn-secondary" style="flex:1; background:#25d366; color:#000; font-weight:800; font-size:12px; display:flex; align-items:center; justify-content:center; gap:6px;" onclick="openWhatsAppQuickModal('${order._id}')">
                        <span>💬 WhatsApp Customer</span>
                    </button>
                    <button type="button" class="btn btn-outline" style="flex:1; border-color:#ef4444; color:#ef4444; font-size:12px; font-weight:700;" onclick="cancelOrderPrompt()">
                        <span>✕ Cancel Order</span>
                    </button>
                </div>
            `;
        } else if (status === 'dispatched') {
            buttonsHtml += `
                <button type="button" class="btn btn-secondary" style="${isTakeaway ? 'display:none;' : 'background:rgba(59,130,246,0.15); border:1px solid #3b82f6; color:#60a5fa; font-weight:800; font-size:13px; padding:11px; display:flex; align-items:center; justify-content:center; gap:8px;'}" onclick="openDispatchModal()">
                    <span>🛵 Change Delivery Boy</span>
                </button>
                <button type="button" class="btn btn-primary" style="background:linear-gradient(135deg, #10b981, #059669); color:#fff; font-weight:900; font-size:14px; padding:12px; display:flex; align-items:center; justify-content:center; gap:8px;" onclick="quickUpdateOrderStatus('delivered')">
                    <span>${isTakeaway ? '✅ Mark Picked Up & Completed' : '🎉 Mark Order as Delivered'}</span>
                </button>
                <div style="display:flex; gap:10px;">
                    <button type="button" class="btn btn-secondary" style="flex:1; background:#25d366; color:#000; font-weight:800; font-size:12px; display:flex; align-items:center; justify-content:center; gap:6px;" onclick="openWhatsAppQuickModal('${order._id}')">
                        <span>💬 WhatsApp Customer</span>
                    </button>
                    <button type="button" class="btn btn-outline" style="flex:1; border-color:#ef4444; color:#ef4444; font-size:12px; font-weight:700;" onclick="cancelOrderPrompt()">
                        <span>✕ Cancel Order</span>
                    </button>
                </div>
            `;
        } else if (status === 'delivered') {
            buttonsHtml += `
                <div style="background:rgba(16, 185, 129, 0.1); border:1.5px solid #10b981; border-radius:10px; padding:12px; text-align:center; color:#34d399; font-weight:800; font-size:13.5px;">
                    ${isTakeaway ? '✅ Order Picked Up Successfully' : '✅ Order Successfully Delivered & Completed'}
                </div>
                <button type="button" class="btn btn-secondary" style="background:#25d366; color:#000; font-weight:800; font-size:12.5px; display:flex; align-items:center; justify-content:center; gap:6px; padding:10px; width:100%;" onclick="openWhatsAppQuickModal('${order._id}')">
                    <span>💬 WhatsApp Customer (Review & Notes)</span>
                </button>
            `;
        } else {
            buttonsHtml += `
                <div style="background:rgba(239, 68, 68, 0.1); border:1.5px solid #ef4444; border-radius:10px; padding:12px; text-align:center; color:#f87171; font-weight:800; font-size:13.5px;">
                    ✕ This Order Was Cancelled
                </div>
            `;
        }

        actionBtnsContainer.innerHTML = buttonsHtml;
    }

    // Set Subtotal, Delivery Charge & Grand Total
    const subtotal = Number(order.subtotal || order.finalTotal || 0);
    const subtotalEl = document.getElementById('ord-modal-subtotal');
    if (subtotalEl) subtotalEl.textContent = `₹${subtotal}`;

    window.recalcOrderModalTotal();
    openModal('order-confirm-modal');
};

window.recalcOrderModalTotal = function() {
    const order = window.currentSelectedOrder;
    if (!order) return;

    const subtotal = Number(order.subtotal || order.finalTotal || 0);
    const discount = Math.max(0, Number(document.getElementById('ord-modal-discount')?.value) || 0);
    const isTakeaway = (order.orderType === 'takeaway');
    const delCharge = isTakeaway ? 0 : (Number(document.getElementById('ord-modal-del-charge')?.value) || 0);
    const finalTotal = Math.max(0, subtotal - discount + delCharge);

    const finalTotalEl = document.getElementById('ord-modal-final-total');
    if (finalTotalEl) finalTotalEl.textContent = `₹${finalTotal}`;
};

window.confirmOrderAndWhatsApp = async function() {
    const order = window.currentSelectedOrder;
    if (!order || !order._id) return;

    const isTakeaway = (order.orderType === 'takeaway');
    const authPin = sessionStorage.getItem('adminPin') || localStorage.getItem('adminPin') || '1234';
    const delCharge = isTakeaway ? 0 : (Number(document.getElementById('ord-modal-del-charge')?.value) || 0);
    const subtotal = Number(order.subtotal || order.finalTotal || 0);
    const discount = Number(document.getElementById('ord-modal-discount')?.value);
    const discountReason = document.getElementById('ord-modal-discount-reason')?.value?.trim() || '';
    const estTime = window.readEstimatedTimeRange('ord-modal-est-time-min', 'ord-modal-est-time-max');
    if (!estTime) return;
    if (!Number.isFinite(discount) || discount < 0 || discount > subtotal) {
        window.showAdminToast('Discount must be between ₹0 and the food subtotal', 'warning');
        return;
    }
    let discountApplied = false;
    if (discount !== Number(order.discount || 0)) {
        if (discount > 0 && !discountReason) {
            window.showAdminToast('Add a reason for the discount', 'warning');
            return;
        }
        try {
            const discountResult = await window.persistOrderDiscount(order, discount, discountReason, authPin);
            Object.assign(order, discountResult);
            discountApplied = true;
        } catch (error) {
            window.showAdminToast(error.message || 'Could not apply discount', 'error');
            return;
        }
    }
    const finalTotal = Math.max(0, subtotal - Number(order.discount || 0) + delCharge);

    let paymentSaved = false;
    try {
        const payment = window.getAcceptPaymentDetails(order, finalTotal, 'ord-accept-payment-panel');
        if (!payment) return;
        if (payment.paid > window.getStoredOrderPaymentDetails(order).paid) {
            const paymentResult = await window.recordAcceptOrderPayment(order, payment, authPin, 'ord-accept-payment-panel');
            Object.assign(order, paymentResult, { paymentCollectedByStore: true });
            paymentSaved = true;
        }
        const res = await fetch(`${API_URL}/orders/${order._id}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'x-admin-pin': authPin,
                'x-pin': authPin
            },
            body: JSON.stringify({
                status: 'accepted',
                deliveryCharge: delCharge,
                finalTotal: finalTotal,
                estimatedTime: estTime
            })
        });

        if (res.ok) {
            Object.assign(order, {
                status: 'accepted',
                deliveryCharge: delCharge,
                finalTotal: finalTotal,
                total: finalTotal,
                estimatedTime: estTime
            });
            window.showAdminToast(`✅ Order #${String(order._id).slice(-6).toUpperCase()} Confirmed!`, 'success');
            closeModal('order-confirm-modal');
            window.fetchAndRenderOrders();

            // Build formatted WhatsApp confirmation message in clean English
            const shortId = String(order._id).slice(-6).toUpperCase();
            const itemsList = (order.items || []).map(it => window.formatAdminWaOrderItem(it)).join('\n') || '• Order Items';
            
            const targetPhone = order.whatsappPhone || order.customerPhone || '';
            const rawPhone = String(targetPhone).replace(/\D/g, '');
            const cleanPhone = rawPhone.length > 10 ? rawPhone.slice(-10) : rawPhone;

            const orderTypeHeader = isTakeaway ? '*🛍️ TAKEAWAY ORDER CONFIRMED — LITTIWALE BARBIL*' : '*✅ ORDER CONFIRMED — LITTIWALE BARBIL*';
            const locationInfo = isTakeaway 
                ? `*📍 Pickup Location:* ${window.CLOUD_KITCHEN_PICKUP_ADDRESS}\n*🗺️ Google Maps Directions:* ${window.CLOUD_KITCHEN_MAP_URL}\n*⏱️ Ready for Pickup in:* ${estTime}` 
                : `*📍 Delivery Address:* ${order.customerAddress || order.deliveryAddress || order.address || 'ADDRESS NOT PROVIDED - CALL CUSTOMER BEFORE DISPATCH'}\n*⏱️ Estimated Delivery:* ${estTime}`;

            const baseUrl = typeof window.getFrontendBaseUrl === 'function' ? window.getFrontendBaseUrl() : 'https://littiwale.co.in';
            const trackingLink = `${baseUrl}/track.html?id=${order._id}`;

            const paymentDetails = window.getStoredOrderPaymentDetails({ ...order, finalTotal, total: finalTotal });
            const paymentNote = paymentDetails.status === 'paid'
                ? `Paid ₹${paymentDetails.paid} ✅`
                : paymentDetails.paid > 0
                    ? `₹${paymentDetails.paid} received, ₹${paymentDetails.due} due`
                    : `₹${paymentDetails.due} due (${order.paymentMethod || 'COD'})`;

            const msg = `${orderTypeHeader}\n\n` +
                        `Hi *${order.customerName || 'Customer'}*,\n` +
                        `Thank you! Your order *#${shortId}* has been accepted and is now cooking fresh in our kitchen! 👨‍🍳🔥\n\n` +
                        `${locationInfo}\n\n` +
                        `*📋 Order Items:*\n${itemsList}\n\n` +
                        `*💰 Bill Breakdown:*\n` +
                        `• Food Items Subtotal: ₹${subtotal}\n` +
                        (discount > 0 ? `• Discount: -₹${discount}\n` : '') +
                        (isTakeaway ? `• Delivery Charge: ₹0 (Self Pickup)\n` : `• Delivery Charge: ₹${delCharge}\n`) +
                        `*👉 Grand Total: ₹${finalTotal} (${paymentNote})*\n\n` +
                        `*🔴 Live Order Tracking & Bill:* ${trackingLink}\n\n` +
                        (isTakeaway ? `We look forward to serving you at our counter. See you shortly! ❤️\n*— Team Littiwale Barbil*` : `We will notify you the moment your food is out for delivery! ❤️\n*— Team Littiwale Barbil*`);

            window.openWhatsAppMessage(`91${cleanPhone}`, msg);
        } else {
            const errorPayload = await res.json().catch(() => ({}));
            const savedMessage = paymentSaved ? 'Payment saved, but order confirmation failed: ' : discountApplied ? 'Discount saved, but order confirmation failed: ' : '';
            window.showAdminToast(`${savedMessage}${errorPayload.error || 'Failed to confirm order. Please verify Admin PIN.'}`, 'error');
        }
    } catch(e) {
        console.error('Confirm order error:', e);
        const savedMessage = paymentSaved ? 'Payment saved, but order confirmation failed: ' : discountApplied ? 'Discount saved, but order confirmation failed: ' : '';
        window.showAdminToast(`${savedMessage}${e.message || 'Error confirming order'}`, 'error');
    }
};

// ==========================================================================
// DELIVERY BOY FLEET MANAGEMENT & ORDER DISPATCH FLOW
// ==========================================================================
window.cachedDeliveryBoys = [];
window.currentDispatchOrder = null;

window.loadDeliveryBoys = async function() {
    try {
        const res = await fetch(`${API_URL}/delivery-boys`);
        if (res.ok) {
            window.cachedDeliveryBoys = await res.json();
            window.renderDeliveryBoysList();
        }
    } catch(e) {
        console.warn('Error loading delivery boys:', e);
    }
};
window.approveRiderApplication = async function(id) {
    const authPin = sessionStorage.getItem('adminPin') || localStorage.getItem('adminPin') || '1234';
    try {
        const res = await fetch(`${API_URL}/rider/applications/${encodeURIComponent(id)}/approve`, { method:'POST', headers:{ 'x-admin-pin':authPin, 'x-pin':authPin } });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Approval failed');
        window.showAdminToast(`✅ Rider approved. Login details emailed. WhatsApp message is ready to send.`, 'success');
        if (data.whatsappUrl) window.open(data.whatsappUrl, '_blank');
        await window.loadDeliveryBoys();
        await window.loadRiderApplications();
    } catch (err) { window.showAdminToast(err.message, 'error'); }
};

window.rejectRiderApplication = async function(id) {
    const authPin = sessionStorage.getItem('adminPin') || localStorage.getItem('adminPin') || '1234';
    try {
        const res = await fetch(`${API_URL}/rider/applications/${encodeURIComponent(id)}`, { method:'DELETE', headers:{ 'x-admin-pin':authPin, 'x-pin':authPin } });
        if (!res.ok) throw new Error('Could not reject request');
        window.showAdminToast('Rider request rejected', 'warning');
        await window.loadRiderApplications();
    } catch (err) { window.showAdminToast(err.message, 'error'); }
};

window.getRiderAssignedOrders = function(boy) {
    const orders = window.cachedOrders || [];
    const riderPhone = String(boy?.phone || '').replace(/\D/g, '').slice(-10);
    return orders.filter(order => {
        const assigned = order.deliveryBoy || order.assignedDeliveryBoy || {};
        const orderPhone = String(assigned.phone || '').replace(/\D/g, '').slice(-10);
        return String(assigned.id || '') === String(boy?.id || '') || (riderPhone && orderPhone && riderPhone === orderPhone);
    });
};

window.getRiderOrderEarning = function(order) {
    const assigned = order?.deliveryBoy || order?.assignedDeliveryBoy || {};
    const earning = Number(assigned.earning || order?.deliveryCharge || 0);
    return Number.isFinite(earning) ? Math.max(0, earning) : 0;
};

window.getRiderOrderDate = function(order) {
    return new Date(order?.createdAt || order?.updatedAt || 0);
};

window.isSameCalendarDay = function(firstDate, secondDate) {
    return firstDate.toDateString() === secondDate.toDateString();
};

window.renderDeliveryBoysList = function() {
    const container = document.getElementById('delivery-boys-list-container');
    if (!container) return;

    const orders = window.cachedOrders || [];
    const sortedDeliveryBoys = [...(window.cachedDeliveryBoys || [])].sort((a, b) => {
        const aOrders = window.getRiderAssignedOrders(a).length;
        const bOrders = window.getRiderAssignedOrders(b).length;
        if (bOrders !== aOrders) return bOrders - aOrders;
        return String(a.name || '').localeCompare(String(b.name || ''));
    });

    const riderCards = sortedDeliveryBoys.map(boy => {
        const assignedOrders = window.getRiderAssignedOrders(boy);
        const now = new Date();
        const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
        const activeOrders = assignedOrders.filter(order => !['delivered', 'cancelled'].includes(String(order.status || '').toLowerCase()));
        const monthEarnings = assignedOrders.filter(order => window.getRiderOrderDate(order) >= monthStart).reduce((sum, order) => sum + window.getRiderOrderEarning(order), 0);

        const totalEarnings = assignedOrders.reduce((sum, order) => sum + window.getRiderOrderEarning(order), 0);

        return `
            <div role="button" tabindex="0" onclick="window.openRiderDetails('${boy.id}')" onkeydown="if(event.key === 'Enter' || event.key === ' ') window.openRiderDetails('${boy.id}')" style="background:var(--bg-card-inner); border:1px solid var(--border-card); border-radius:12px; padding:12px 14px; display:flex; flex-direction:column; gap:10px; min-height:190px; cursor:pointer;">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px;">
                    <div>
                        <div style="font-weight:800; color:#fff; font-size:13.5px; display:flex; align-items:center; gap:6px;">
                            <span>🛵</span> <span>${boy.name}</span>
                        </div>
                        <div style="font-size:11.5px; color:#38bdf8; font-weight:600; margin-top:2px;">
                            📞 +91 ${boy.phone}
                        </div>
                    </div>
                    <div style="display:flex; gap:6px;">
                        <a href="https://wa.me/91${boy.phone}" target="_blank" onclick="event.stopPropagation()" class="btn btn-sm" style="padding:5px 8px; font-size:11px; background:#25d366; color:#000; font-weight:700; text-decoration:none; border-radius:6px;" title="Chat with Rider">
                            <i class="fab fa-whatsapp"></i>
                        </a>
                        <button type="button" class="btn btn-sm btn-outline" style="padding:5px 8px; font-size:11px; border-color:#ef4444; color:#ef4444; border-radius:6px;" onclick="event.stopPropagation(); window.deleteDeliveryBoy('${boy.id}')" title="Remove Rider">
                            <i class="fas fa-trash-alt"></i>
                        </button>
                    </div>
                </div>

                <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
                    <div style="padding:8px 10px; border-radius:10px; background:rgba(59,130,246,0.10); border:1px solid rgba(59,130,246,0.25);">
                        <div style="font-size:10px; color:#93c5fd; text-transform:uppercase; letter-spacing:0.6px; font-weight:700;"><i class="fas fa-box"></i> Orders</div>
                        <div style="font-size:17px; color:#fff; font-weight:900; margin-top:3px;">${assignedOrders.length}</div>
                    </div>
                    <div style="padding:8px 10px; border-radius:10px; background:rgba(16,185,129,0.10); border:1px solid rgba(16,185,129,0.25);">
                        <div style="font-size:10px; color:#86efac; text-transform:uppercase; letter-spacing:0.6px; font-weight:700;"><i class="fas fa-wallet"></i> Earnings</div>
                        <div style="font-size:17px; color:#fff; font-weight:900; margin-top:3px;">₹${Number(totalEarnings).toLocaleString('en-IN')}</div>
                    </div>
                </div>

                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; font-size:10.5px; color:#cbd5e1; line-height:1.5;">
                    <span><i class="fas fa-bolt" style="color:#fbbf24;"></i> Active: <strong>${activeOrders.length}</strong></span>
                    <span><i class="fas fa-chart-line" style="color:#34d399;"></i> This month: <strong>₹${monthEarnings.toLocaleString('en-IN')}</strong></span>
                </div>
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; font-size:11px; color:#94a3b8; line-height:1.5; border-top:1px solid rgba(255,255,255,0.07); padding-top:8px;">
                    <span>${assignedOrders.length ? `<i class="fas fa-clock" style="color:#38bdf8;"></i> Latest: ${assignedOrders.slice().sort((a, b) => window.getRiderOrderDate(b) - window.getRiderOrderDate(a)).slice(0, 2).map(order => `#${String(order._id || order.orderId || '').slice(-6).toUpperCase()}`).join(', ')}` : '<i class="fas fa-inbox"></i> No assigned orders yet'}</span>
                    <span style="color:#38bdf8; font-weight:700;">View details <i class="fas fa-arrow-right"></i></span>
                </div>
            </div>
        `;
    }).join('');

    if (!window.cachedDeliveryBoys || window.cachedDeliveryBoys.length === 0) {
        container.innerHTML = `
            <div style="grid-column:1/-1; padding:20px; text-align:center; background:rgba(255,255,255,0.02); border:1px dashed rgba(255,255,255,0.1); border-radius:10px; color:#94a3b8; font-size:12.5px;">
                🛵 No delivery boys added yet. Click "+ Add Delivery Boy" above to add riders to your fleet.
            </div>
        `;
        return;
    }

    container.innerHTML = riderCards;
};

window.openRiderDetails = function(riderId) {
    const rider = (window.cachedDeliveryBoys || []).find(item => String(item.id) === String(riderId));
    const content = document.getElementById('rider-detail-content');
    const title = document.getElementById('rider-detail-title');
    if (!rider || !content || !title) return;

    const orders = window.getRiderAssignedOrders(rider).slice().sort((a, b) => window.getRiderOrderDate(b) - window.getRiderOrderDate(a));
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const todayOrders = orders.filter(order => window.isSameCalendarDay(window.getRiderOrderDate(order), now));
    const monthOrders = orders.filter(order => window.getRiderOrderDate(order) >= monthStart);
    const activeOrders = orders.filter(order => !['delivered', 'cancelled'].includes(String(order.status || '').toLowerCase()));
    const totalEarnings = orders.reduce((sum, order) => sum + window.getRiderOrderEarning(order), 0);
    const todayEarnings = todayOrders.reduce((sum, order) => sum + window.getRiderOrderEarning(order), 0);
    const monthEarnings = monthOrders.reduce((sum, order) => sum + window.getRiderOrderEarning(order), 0);

    title.innerHTML = `<i class="fas fa-motorcycle" style="color:#38bdf8;"></i> ${rider.name}`;
    content.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; margin-bottom:16px; padding:12px; border-radius:12px; background:rgba(56,189,248,0.08); border:1px solid rgba(56,189,248,0.2);">
            <div><div style="color:#fff; font-weight:800;">${rider.name}</div><div style="color:#94a3b8; font-size:12px; margin-top:4px;"><i class="fas fa-phone-alt"></i> +91 ${rider.phone}</div></div>
            <a href="https://wa.me/91${rider.phone}" target="_blank" class="btn btn-sm" style="background:#25d366; color:#000; font-weight:800; text-decoration:none;"><i class="fab fa-whatsapp"></i> Chat</a>
        </div>
        <div style="display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:9px; margin-bottom:16px;">
            <div style="padding:11px; border-radius:10px; background:rgba(16,185,129,0.1); border:1px solid rgba(16,185,129,0.25);"><div style="font-size:10px; color:#86efac; text-transform:uppercase; font-weight:700;"><i class="fas fa-calendar-day"></i> Today</div><div style="font-size:18px; color:#fff; font-weight:900; margin-top:3px;">₹${todayEarnings.toLocaleString('en-IN')}</div><div style="font-size:10px; color:#94a3b8;">${todayOrders.length} deliveries</div></div>
            <div style="padding:11px; border-radius:10px; background:rgba(245,158,11,0.1); border:1px solid rgba(245,158,11,0.25);"><div style="font-size:10px; color:#fcd34d; text-transform:uppercase; font-weight:700;"><i class="fas fa-calendar-alt"></i> This Month</div><div style="font-size:18px; color:#fff; font-weight:900; margin-top:3px;">₹${monthEarnings.toLocaleString('en-IN')}</div><div style="font-size:10px; color:#94a3b8;">${monthOrders.length} deliveries</div></div>
            <div style="padding:11px; border-radius:10px; background:rgba(59,130,246,0.1); border:1px solid rgba(59,130,246,0.25);"><div style="font-size:10px; color:#93c5fd; text-transform:uppercase; font-weight:700;"><i class="fas fa-route"></i> Active</div><div style="font-size:18px; color:#fff; font-weight:900; margin-top:3px;">${activeOrders.length}</div><div style="font-size:10px; color:#94a3b8;">current assignments</div></div>
            <div style="padding:11px; border-radius:10px; background:rgba(168,85,247,0.1); border:1px solid rgba(168,85,247,0.25);"><div style="font-size:10px; color:#d8b4fe; text-transform:uppercase; font-weight:700;"><i class="fas fa-coins"></i> Lifetime</div><div style="font-size:18px; color:#fff; font-weight:900; margin-top:3px;">₹${totalEarnings.toLocaleString('en-IN')}</div><div style="font-size:10px; color:#94a3b8;">${orders.length} total deliveries</div></div>
        </div>
        <div style="font-size:12px; color:#fff; font-weight:800; margin-bottom:8px;"><i class="fas fa-list" style="color:#38bdf8;"></i> Latest Deliveries</div>
        <div style="display:grid; gap:7px; max-height:250px; overflow-y:auto;">
            ${orders.length ? orders.slice(0, 8).map(order => {
                const orderId = String(order._id || order.orderId || '').slice(-6).toUpperCase();
                const status = String(order.status || 'pending').toUpperCase();
                const statusColor = status === 'DELIVERED' ? '#34d399' : (status === 'CANCELLED' ? '#f87171' : '#fbbf24');
                return `<div style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:9px 10px; border-radius:9px; background:rgba(255,255,255,0.035); border:1px solid rgba(255,255,255,0.07);"><div><div style="color:#fff; font-weight:700; font-size:12px;"><i class="fas fa-receipt" style="color:#38bdf8;"></i> #${orderId}</div><div style="font-size:10.5px; color:#94a3b8; margin-top:3px;">${order.customerName || 'Customer'} · ${window.getRiderOrderDate(order).toLocaleDateString('en-IN')}</div></div><div style="text-align:right;"><div style="color:#86efac; font-weight:800; font-size:12px;">₹${window.getRiderOrderEarning(order).toLocaleString('en-IN')}</div><div style="font-size:9px; color:${statusColor}; font-weight:800; margin-top:3px;">${status}</div></div></div>`;
            }).join('') : '<div style="padding:18px; text-align:center; color:#94a3b8; border:1px dashed rgba(255,255,255,0.12); border-radius:9px;">No deliveries assigned yet.</div>'}
        </div>
    `;
    openModal('rider-detail-modal');
};

window.openAddDeliveryBoyModal = function() {
    const nameInput = document.getElementById('new-rider-name');
    const phoneInput = document.getElementById('new-rider-phone');
    const emailInput = document.getElementById('new-rider-email');
    if (nameInput) nameInput.value = '';
    if (phoneInput) phoneInput.value = '';
    if (emailInput) emailInput.value = '';
    openModal('add-delivery-boy-modal');
};

window.handleSaveNewDeliveryBoy = async function(e) {
    if (e) e.preventDefault();
    const name = document.getElementById('new-rider-name')?.value?.trim();
    const phone = document.getElementById('new-rider-phone')?.value?.trim();
    const email = document.getElementById('new-rider-email')?.value?.trim() || '';
    const authPin = sessionStorage.getItem('adminPin') || localStorage.getItem('adminPin') || '1234';

    if (!name || !phone) {
        window.showAdminToast('Please enter both Rider Name and Phone number', 'error');
        return;
    }

    try {
        const res = await fetch(`${API_URL}/delivery-boys`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-admin-pin': authPin,
                'x-pin': authPin
            },
            body: JSON.stringify({ name, phone, email })
        });

        if (res.ok) {
            const data = await res.json();
            window.showAdminToast(`🛵 Rider "${name}" added. Login: ${phone} | Password: ${data.defaultPassword || 'Littiwale@2026'}`, 'success');
            closeModal('add-delivery-boy-modal');
            await window.loadDeliveryBoys();
            // Also refresh dispatch dropdown if open
            if (window.currentDispatchOrder) {
                window.populateDispatchRidersDropdown();
            }
        } else {
            window.showAdminToast('Failed to add delivery boy', 'error');
        }
    } catch(err) {
        window.showAdminToast('Error adding delivery boy', 'error');
    }
};

// Universal Sleek Modal Confirmation (Replaces native browser confirm())
window.showAdminConfirm = function(message, opts = {}) {
    return new Promise(resolve => {
        const msgEl = document.getElementById('admin-confirm-message');
        const titleEl = document.getElementById('admin-confirm-title');
        const iconEl = document.getElementById('admin-confirm-icon');
        const okBtn = document.getElementById('admin-confirm-btn-ok');
        const cancelBtn = document.getElementById('admin-confirm-btn-cancel');

        if (msgEl) msgEl.textContent = message || 'Are you sure you want to proceed?';
        if (titleEl) titleEl.textContent = opts.title || 'Confirm Action';
        if (iconEl) iconEl.textContent = opts.icon || '⚠️';
        if (okBtn) {
            okBtn.textContent = opts.okText || 'Yes, Proceed';
            okBtn.style.background = opts.okColor || '#ef4444';
        }
        if (cancelBtn) cancelBtn.textContent = opts.cancelText || 'Cancel';

        const handleOk = () => {
            cleanup();
            resolve(true);
        };
        const handleCancel = () => {
            cleanup();
            resolve(false);
        };
        const cleanup = () => {
            closeModal('admin-action-confirm-modal');
            okBtn?.removeEventListener('click', handleOk);
            cancelBtn?.removeEventListener('click', handleCancel);
        };

        okBtn?.addEventListener('click', handleOk);
        cancelBtn?.addEventListener('click', handleCancel);
        openModal('admin-action-confirm-modal');
    });
};

window.deleteDeliveryBoy = async function(id) {
    if (!id) return;
    const confirmed = await window.showAdminConfirm('Are you sure you want to remove this delivery boy from fleet?', {
        title: 'Remove Delivery Partner',
        icon: '🛵',
        okText: 'Yes, Remove Rider',
        okColor: '#ef4444'
    });
    if (!confirmed) return;

    const authPin = sessionStorage.getItem('adminPin') || localStorage.getItem('adminPin') || '1234';

    try {
        const res = await fetch(`${API_URL}/delivery-boys/${id}`, {
            method: 'DELETE',
            headers: {
                'x-admin-pin': authPin,
                'x-pin': authPin
            }
        });

        if (res.ok) {
            window.showAdminToast('Rider removed from fleet', 'warning');
            await window.loadDeliveryBoys();
        } else {
            window.showAdminToast('Failed to remove rider', 'error');
        }
    } catch(e) {
        window.showAdminToast('Error removing rider', 'error');
    }
};

window.populateDispatchRidersDropdown = function() {
    const selectEl = document.getElementById('dispatch-delivery-boy-select');
    if (!selectEl) return;

    const boys = window.cachedDeliveryBoys || [];
    let optionsHtml = '';

    if (boys.length === 0) {
        optionsHtml = `
            <option value="default_1" data-name="Littiwale Rider" data-phone="6370680744">🛵 Littiwale Barbil Delivery Partner (+91 6370680744)</option>
            <option value="__custom__">➕ Enter Other / Third-Party Rider...</option>
        `;
    } else {
        optionsHtml = boys.map((b, idx) => `
            <option value="${b.id}" data-rider-id="${b.id}" data-name="${b.name}" data-phone="${b.phone}" ${idx === 0 ? 'selected' : ''}>
                🛵 ${b.name} (+91 ${b.phone})
            </option>
        `).join('') + `<option value="__custom__">➕ Enter Custom / Third-Party Rider...</option>`;
    }

    selectEl.innerHTML = optionsHtml;
    const assignedRider = window.currentDispatchOrder?.deliveryBoy || window.currentDispatchOrder?.assignedDeliveryBoy;
    if (assignedRider) {
        const assignedOption = Array.from(selectEl.options).find(option =>
            String(option.getAttribute('data-rider-id') || '') === String(assignedRider.id || '') ||
            String(option.getAttribute('data-phone') || '').replace(/\D/g, '').slice(-10) === String(assignedRider.phone || '').replace(/\D/g, '').slice(-10)
        );
        if (assignedOption) {
            selectEl.value = assignedOption.value;
        } else {
            const preservedOption = document.createElement('option');
            preservedOption.value = assignedRider.id || `assigned_${String(assignedRider.phone || '').replace(/\D/g, '')}`;
            preservedOption.setAttribute('data-rider-id', assignedRider.id || '');
            preservedOption.setAttribute('data-name', assignedRider.name || 'Assigned Rider');
            preservedOption.setAttribute('data-phone', assignedRider.phone || '');
            preservedOption.textContent = `🛵 Current: ${assignedRider.name || 'Assigned Rider'} (+91 ${assignedRider.phone || 'N/A'})`;
            selectEl.insertBefore(preservedOption, selectEl.firstChild);
            selectEl.value = preservedOption.value;
        }
    }
    const summaryEl = document.getElementById('dispatch-assigned-rider-summary');
    if (summaryEl) {
        summaryEl.style.display = assignedRider?.name ? 'block' : 'none';
        summaryEl.innerHTML = assignedRider?.name
            ? `✅ Currently assigned: <strong>${assignedRider.name}</strong> (+91 ${assignedRider.phone || 'N/A'})<br><span style="color:#94a3b8;">Selecting another rider will unassign this rider from the order.</span>`
            : '';
    }
    window.onDispatchRiderSelected();
};

window.onDispatchRiderSelected = function() {
    const selectEl = document.getElementById('dispatch-delivery-boy-select');
    const customFields = document.getElementById('dispatch-custom-rider-fields');
    if (!selectEl || !customFields) return;

    if (selectEl.value === '__custom__') {
        customFields.style.display = 'grid';
    } else {
        customFields.style.display = 'none';
    }
};

window.openDispatchModal = async function(orderId = null) {
    let order = null;
    if (orderId) {
        order = (window.cachedOrders || []).find(o => String(o._id) === String(orderId) || String(o._id).slice(-6).toUpperCase() === String(orderId).toUpperCase());
    } else {
        order = window.currentSelectedOrder;
    }

    if (!order || !order._id) {
        window.showAdminToast('Order not found', 'error');
        return;
    }

    window.currentDispatchOrder = order;
    const shortId = String(order._id).slice(-6).toUpperCase();

    // Populate Modal Details
    const titleEl = document.getElementById('dispatch-modal-title');
    if (titleEl) titleEl.textContent = `Dispatch Order #${shortId}`;

    const custNameEl = document.getElementById('dispatch-cust-name');
    if (custNameEl) custNameEl.textContent = order.customerName || 'Customer';

    const custPhoneEl = document.getElementById('dispatch-cust-phone');
    if (custPhoneEl) custPhoneEl.textContent = `+91 ${order.customerPhone || 'N/A'}`;

    const custAddrEl = document.getElementById('dispatch-cust-address');
    if (custAddrEl) custAddrEl.textContent = order.customerAddress || order.deliveryAddress || order.address || (order.orderType === 'takeaway' ? 'Self Pickup at Kitchen' : 'Address Not Provided');

    const totalVal = Number(order.finalTotal || order.subtotal || 0);
    const totalEl = document.getElementById('dispatch-order-total');
    if (totalEl) totalEl.textContent = `Total: ₹${totalVal} (${order.paymentMethod || 'COD'})`;

    const collectLabel = document.getElementById('dispatch-collect-cash-label');
    if (collectLabel) {
        collectLabel.textContent = `💵 Collect Cash from Customer (₹${totalVal})`;
    }

    const savedAmountPaid = Math.max(0, Number(order.amountPaid || 0));
    const savedPaymentStatus = String(order.paymentStatus || '').toLowerCase();
    const paymentMethodSelect = document.getElementById('dispatch-payment-method');
    if (paymentMethodSelect) {
        const lastPayment = Array.isArray(order.paymentTransactions) ? order.paymentTransactions.at(-1) : null;
        paymentMethodSelect.value = ['cash', 'upi', 'other'].includes(lastPayment?.method)
            ? lastPayment.method
            : (order.paymentMethod === 'UPI' ? 'upi' : 'cash');
    }
    const payCollectRadio = document.getElementById('dispatch-pay-collect');
    const payPartialRadio = document.getElementById('dispatch-pay-partial');
    const payPrepaidRadio = document.getElementById('dispatch-pay-prepaid');
    const partialAmountInput = document.getElementById('dispatch-amount-paid');
    if (savedPaymentStatus === 'partial' || (savedAmountPaid > 0 && savedAmountPaid < totalVal)) {
        if (payPartialRadio) payPartialRadio.checked = true;
        if (partialAmountInput) partialAmountInput.value = savedAmountPaid;
    } else if (order.paymentCollectedByStore || savedPaymentStatus === 'paid') {
        if (payPrepaidRadio) payPrepaidRadio.checked = true;
    } else {
        if (payCollectRadio) payCollectRadio.checked = true;
    }
    window.onDispatchPaymentChoiceChanged();

    // Ensure delivery boys are loaded
    if (!window.cachedDeliveryBoys || window.cachedDeliveryBoys.length === 0) {
        await window.loadDeliveryBoys();
    }
    window.populateDispatchRidersDropdown();

    const earningInput = document.getElementById('dispatch-rider-earning');
    if (earningInput) earningInput.value = Number(order.deliveryCharge || 0);

    openModal('order-dispatch-modal');
};

window.onDispatchPaymentChoiceChanged = function() {
    const partialRadio = document.getElementById('dispatch-pay-partial');
    const amountInput = document.getElementById('dispatch-amount-paid');
    if (amountInput) amountInput.style.display = partialRadio?.checked ? 'block' : 'none';
    const order = window.currentDispatchOrder;
    const collectLabel = document.getElementById('dispatch-collect-cash-label');
    if (order && collectLabel) {
        const payment = window.getStoredOrderPaymentDetails(order);
        collectLabel.textContent = `💵 Collect Cash from Customer (₹${payment.due})`;
    }
};

window.getStoredOrderPaymentDetails = function(order) {
    const total = Math.max(0, Number(order?.finalTotal || order?.subtotal || 0));
    let paid = Math.max(0, Number(order?.amountPaid || 0));
    const hasPaymentHistory = Array.isArray(order?.paymentTransactions) && order.paymentTransactions.length > 0;
    if (!paid && !hasPaymentHistory && order?.paymentCollectedByStore) paid = total;
    const due = Math.max(0, total - paid);
    const status = due === 0 ? 'paid' : (paid > 0 ? 'partial' : 'pending');
    return { total, paid, due, status };
};

window.initializeAcceptPaymentChoices = function(order, panelId) {
    const panel = document.getElementById(panelId);
    if (!panel) return;

    const payment = window.getStoredOrderPaymentDetails(order);
    const choice = payment.status === 'paid' ? 'prepaid' : (payment.status === 'partial' ? 'partial' : 'collect');
    const radio = panel.querySelector(`input[type="radio"][value="${choice}"]`);
    if (radio) radio.checked = true;

    const amountInput = panel.querySelector('[data-accept-payment-amount]');
    if (amountInput) amountInput.value = payment.paid > 0 ? String(payment.paid) : '';

    const methodInput = panel.querySelector('[data-accept-payment-method]');
    const lastPayment = Array.isArray(order?.paymentTransactions) ? order.paymentTransactions.at(-1) : null;
    const savedMethod = String(lastPayment?.method || '').toLowerCase();
    const orderMethod = String(order?.paymentMethod || '').toLowerCase();
    if (methodInput) {
        methodInput.value = ['cash', 'upi', 'other'].includes(savedMethod)
            ? savedMethod
            : (orderMethod === 'upi' ? 'upi' : 'cash');
    }
    window.onAcceptPaymentChoiceChanged(panelId);
};

window.onAcceptPaymentChoiceChanged = function(panelId) {
    const panel = document.getElementById(panelId);
    const amountInput = panel?.querySelector('[data-accept-payment-amount]');
    const partialSelected = panel?.querySelector('input[type="radio"][value="partial"]')?.checked;
    if (amountInput) amountInput.style.display = partialSelected ? 'block' : 'none';
};

window.getAcceptPaymentDetails = function(order, total, panelId) {
    const panel = document.getElementById(panelId);
    const stored = window.getStoredOrderPaymentDetails(order);
    const selected = panel?.querySelector('input[type="radio"]:checked')?.value || 'collect';
    let paid = stored.paid;

    if (selected === 'prepaid') {
        paid = Math.max(stored.paid, total);
    } else if (selected === 'partial') {
        paid = Number(panel?.querySelector('[data-accept-payment-amount]')?.value || 0);
        if (!Number.isFinite(paid) || paid <= 0 || paid >= total || paid < stored.paid) {
            window.showAdminToast(`Advance must be at least ₹${stored.paid} and less than total ₹${total}`, 'warning');
            return null;
        }
    }

    const due = Math.max(0, total - paid);
    return {
        total,
        paid,
        due,
        status: due === 0 ? 'paid' : (paid > 0 ? 'partial' : 'pending')
    };
};

window.recordAcceptOrderPayment = async function(order, payment, authPin, panelId) {
    const stored = window.getStoredOrderPaymentDetails(order);
    const panel = document.getElementById(panelId);
    const method = panel?.querySelector('[data-accept-payment-method]')?.value || 'cash';
    const amount = payment.paid - stored.paid;
    if (amount <= 0) return {};

    const response = await fetch(`${API_URL}/orders/${order._id}/payments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-pin': authPin, 'x-pin': authPin },
        body: JSON.stringify({
            amount,
            method,
            note: payment.status === 'paid' ? 'Already paid before order acceptance' : 'Advance received before order acceptance',
            collectedByStore: true
        })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'Could not save the payment received');
    return result;
};

window.getDispatchPaymentDetails = function(order) {
    const stored = window.getStoredOrderPaymentDetails(order);
    const selected = document.querySelector('input[name="dispatch-payment-choice"]:checked')?.value || 'collect';
    let paid = stored.paid;

    if (selected === 'prepaid') {
        paid = stored.total;
    } else if (selected === 'partial') {
        paid = Number(document.getElementById('dispatch-amount-paid')?.value || 0);
        if (!Number.isFinite(paid) || paid <= 0 || paid >= stored.total) {
            window.showAdminToast(`Advance must be greater than ₹0 and less than total ₹${stored.total}`, 'warning');
            return null;
        }
    }
    if (paid < stored.paid) {
        window.showAdminToast('Recorded payments cannot be reduced here; use the payment history to reconcile them', 'warning');
        return null;
    }

    const due = Math.max(0, stored.total - paid);
    return {
        total: stored.total,
        paid,
        due,
        status: due === 0 ? 'paid' : (paid > 0 ? 'partial' : 'pending'),
        mode: due === 0 ? 'full' : (paid > 0 ? 'partial' : 'full'),
        collectedByStore: paid > 0
    };
};

window.getSelectedDispatchRider = function() {
    const selectEl = document.getElementById('dispatch-delivery-boy-select');
    const currentOrder = window.currentDispatchOrder || window.currentSelectedOrder;
    const currentAssigned = currentOrder?.deliveryBoy || currentOrder?.assignedDeliveryBoy;

    if (!selectEl) {
        if (currentAssigned?.name || currentAssigned?.phone) {
            return {
                id: currentAssigned.id || '',
                name: currentAssigned.name || 'Littiwale Direct Delivery',
                phone: String(currentAssigned.phone || '').replace(/\D/g, '').slice(-10) || '6370680744'
            };
        }
        return { id: '', name: 'Littiwale Direct Delivery', phone: '6370680744' };
    }

    if (selectEl.value === '__custom__') {
        const customName = document.getElementById('dispatch-custom-rider-name')?.value?.trim() || 'Littiwale Direct Delivery';
        const customPhone = (document.getElementById('dispatch-custom-rider-phone')?.value || '6370680744').replace(/\D/g, '').slice(-10);
        const customEmail = document.getElementById('dispatch-custom-rider-email')?.value?.trim() || '';
        return { id: '', name: customName, phone: customPhone || '6370680744', email: customEmail };
    }

    const opt = selectEl.options[selectEl.selectedIndex];
    const name = opt ? (opt.getAttribute('data-name') || opt.text) : (currentAssigned?.name || 'Littiwale Direct Delivery');
    const phone = opt ? (opt.getAttribute('data-phone') || '6370680744') : (String(currentAssigned?.phone || '').replace(/\D/g, '').slice(-10) || '6370680744');
    return { id: opt?.getAttribute('data-rider-id') || selectEl.value || currentAssigned?.id || '', name, phone, email: '' };
};

window.sendDeliveryBoyDispatchWhatsApp = function() {
    const order = window.currentDispatchOrder;
    if (!order || !order._id) {
        window.showAdminToast('No active order selected', 'error');
        return;
    }

    const rider = window.getSelectedDispatchRider();
    const riderEarning = Math.max(0, Number(document.getElementById('dispatch-rider-earning')?.value || order.deliveryCharge || 0));
    const shortId = String(order._id).slice(-6).toUpperCase();
    const itemsList = (order.items || []).map(it => window.formatAdminWaOrderItem(it)).join('\n') || '• Food Items';
    
    const subtotal = Number(order.subtotal || order.finalTotal || 0);
    const delCharge = Number(order.deliveryCharge || 0);
    const discount = Number(order.discount || 0);
    const finalTotal = Number(order.finalTotal || (subtotal - discount + delCharge));
    const payment = window.getDispatchPaymentDetails(order);
    if (!payment) return;
    const paymentInstruction = payment.status === 'paid'
        ? `👉 *[ ₹0 — PAYMENT FULLY RECEIVED ✅ DO NOT COLLECT CASH ]*`
        : payment.status === 'partial'
            ? `👉 *[ COLLECT ₹${payment.due} BALANCE FROM CUSTOMER ]* 💵\n(Advance already received: ₹${payment.paid})`
            : `👉 *[ COLLECT ₹${payment.due} CASH FROM CUSTOMER ]* 💵\n(Total includes Food ₹${subtotal} + Delivery ₹${delCharge})`;

    const gpsLine = order.gpsLink ? `\n*📍 Google Maps:* ${order.gpsLink}` : '';
    const riderPortalUrl = 'https://rider.littiwale.co.in';

    const slip = `📦 *NEW DELIVERY TASK — LITTIWALE BARBIL*\n\n` +
                 `*Order ID:* *#${shortId}*\n` +
                 `*Customer Name:* *${order.customerName || 'Customer'}*\n` +
                 `*Customer Phone:* +91 ${order.customerPhone || 'N/A'}\n` +
                 `*Delivery Address:* ${order.customerAddress || order.deliveryAddress || order.address || 'ADDRESS NOT PROVIDED - CALL CUSTOMER BEFORE DISPATCH'}${order.landmark ? ` (Landmark: ${order.landmark})` : ''}${gpsLine}\n\n` +
                 `*📋 Order Items:*\n${itemsList}\n\n` +
                 `*💰 BILL BREAKDOWN:*\n` +
                 `• Food Items: ₹${subtotal}\n` +
                 `• Delivery Charge: ₹${delCharge}\n` +
                 (discount > 0 ? `• Discount: -₹${discount}\n` : '') +
                 `• Total Order Value: ₹${finalTotal}\n\n` +
                 `*💳 PAYMENT INSTRUCTION:*\n${paymentInstruction}\n\n` +
                 `*🔐 RIDER PORTAL:*\n` +
                 `Portal: ${riderPortalUrl}\n` +
                 `Login ID: Your registered mobile number\n` +
                 `Initial password: Littiwale@2026 (change after first login)\n\n` +
                 `⚠️ *Please deliver steaming hot, safely & verify customer phone before handover!* 🚀`;

    const cleanRiderPhone = String(rider.phone).replace(/\D/g, '').slice(-10);
    window.openWhatsAppMessage(`91${cleanRiderPhone}`, slip);
    window.showAdminToast(`📲 Dispatch slip opened for ${rider.name}!`, 'success');
};

window.sendCustomerDispatchWhatsApp = function() {
    const order = window.currentDispatchOrder;
    if (!order || !order._id) {
        window.showAdminToast('No active order selected', 'error');
        return;
    }

    const rider = window.getSelectedDispatchRider();
    const shortId = String(order._id).slice(-6).toUpperCase();
    const targetPhone = order.whatsappPhone || order.customerPhone || '';
    const cleanCustPhone = String(targetPhone).replace(/\D/g, '').slice(-10);

    const payment = window.getStoredOrderPaymentDetails(order);
    const paymentStatusText = payment.status === 'paid'
        ? `₹0 (Already Paid ✅)`
        : payment.status === 'partial'
            ? `₹${payment.due} (Balance Due; ₹${payment.paid} advance received 💵)`
            : `₹${payment.due} (Cash on Delivery 💵)`;

    const baseUrl = typeof window.getFrontendBaseUrl === 'function' ? window.getFrontendBaseUrl() : 'https://littiwale.co.in';
    const trackingLink = `${baseUrl}/track.html?id=${order._id}`;

    const msg = `🛵 *YOUR FOOD IS ON THE WAY! — LITTIWALE BARBIL*\n\n` +
                `Hi *${order.customerName || 'Customer'}*,\n` +
                `Great news! Your order *#${shortId}* is freshly packed and has left the kitchen! 💨\n\n` +
                `*🛵 Delivery Partner:* *${rider.name}*\n` +
                `*📞 Rider Contact:* +91 ${rider.phone}\n\n` +
                 `*📍 Delivery Address:* ${order.customerAddress || order.deliveryAddress || order.address || 'ADDRESS NOT PROVIDED - CALL CUSTOMER BEFORE DISPATCH'}\n` +
                `*💰 Amount to Pay:* ${paymentStatusText}\n\n` +
                `*🔴 Live Track Your Order:* ${trackingLink}\n\n` +
                `For any delivery assistance, feel free to call our rider directly. Enjoy your meal! ❤️\n` +
                `*— Team Littiwale Barbil*`;

    if (cleanCustPhone) {
        window.openWhatsAppMessage(`91${cleanCustPhone}`, msg);
        window.showAdminToast(`💬 "Out for Delivery" note opened for Customer!`, 'success');
    } else {
        window.showAdminToast('Customer phone number unavailable', 'warning');
    }
};

window.markTakeawayReady = async function(orderId) {
    const orders = window.cachedOrders || [];
    const order = (orderId ? (orders.find(o => String(o._id) === String(orderId)) || orders.find(o => String(o.id) === String(orderId))) : null) || window.currentSelectedOrder;
    if (!order || !order._id) return;
    const authPin = sessionStorage.getItem('adminPin') || localStorage.getItem('adminPin') || '1234';
    try {
        const res = await fetch(`${API_URL}/orders/${order._id}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'x-admin-pin': authPin,
                'x-pin': authPin
            },
            body: JSON.stringify({
                status: 'dispatched'
            })
        });
        if (res.ok) {
            window.showAdminToast(`🛍️ Order #${String(order._id).slice(-6).toUpperCase()} marked Ready for Pickup!`, 'success');
            closeModal('order-confirm-modal');
            closeModal('order-quick-modal');
            window.fetchAndRenderOrders();
            window.sendTakeawayReadyWhatsApp(order._id);
        } else {
            const errorPayload = await res.json().catch(() => ({}));
            window.showAdminToast(errorPayload.error || 'Failed to update status. Verify Admin PIN.', 'error');
        }
    } catch(e) {
        console.error('Mark takeaway ready error:', e);
        window.showAdminToast('Error marking order ready', 'error');
    }
};

window.sendTakeawayReadyWhatsApp = function(orderId) {
    const orders = window.cachedOrders || [];
    const order = (orderId ? (orders.find(o => String(o._id) === String(orderId)) || orders.find(o => String(o.id) === String(orderId))) : null) || window.currentSelectedOrder;
    if (!order || !order._id) return;

    const shortId = String(order._id).slice(-6).toUpperCase();
    const targetPhone = order.whatsappPhone || order.customerPhone || '';
    const cleanCustPhone = String(targetPhone).replace(/\D/g, '').slice(-10);
    const custName = order.customerName || 'Customer';
    const finalTotal = Number(order.finalTotal || order.subtotal || 0);
    const payment = window.getStoredOrderPaymentDetails(order);
    const paymentText = payment.status === 'paid' ? `₹0 (Already Paid ✅)` : `₹${payment.due} (Pay at Counter 💵)`;

    const baseUrl = typeof window.getFrontendBaseUrl === 'function' ? window.getFrontendBaseUrl() : 'https://littiwale.co.in';
    const trackingLink = `${baseUrl}/track.html?id=${order._id}`;

    const msg = `🛍️ *YOUR ORDER IS READY FOR PICKUP! — LITTIWALE BARBIL*\n\n` +
                `Hi *${custName}*,\n` +
                `Your order *#${shortId}* has been freshly packed, hot and ready for collection! 🍱🔥\n\n` +
                `*📍 Pickup Location:* ${window.CLOUD_KITCHEN_PICKUP_ADDRESS}\n` +
                `*🗺️ Google Maps Directions:* ${window.CLOUD_KITCHEN_MAP_URL}\n` +
                `*💰 Amount to Pay at Counter:* ${paymentText}\n\n` +
                `*🔴 View Order Slip:* ${trackingLink}\n\n` +
                `Please visit our cloud kitchen and share your Order ID (*#${shortId}*) to collect your hot meal. Thank you! ❤️\n` +
                `*— Team Littiwale Barbil*`;

    if (cleanCustPhone) {
        window.openWhatsAppMessage(`91${cleanCustPhone}`, msg);
        window.showAdminToast(`💬 "Ready for Pickup" alert opened for ${custName}!`, 'success');
    } else {
        window.showAdminToast('Customer phone number unavailable', 'warning');
    }
};

window.buildCustomerDeliveredWhatsAppMessage = function(order, options = {}) {
    const shortId = order._id ? String(order._id).slice(-6).toUpperCase() : 'LW-ORD';
    const custName = order.customerName || 'Foodie';
    const baseUrl = typeof window.getFrontendBaseUrl === 'function' ? window.getFrontendBaseUrl() : 'https://littiwale.co.in';
    const isTakeaway = ['takeaway', 'pickup'].includes(String(order.orderType || '').toLowerCase());
    const completionTitle = isTakeaway ? 'ORDER PICKED UP — THANK YOU FOR CHOOSING LITTIWALE!' : 'ORDER DELIVERED — THANK YOU FOR CHOOSING LITTIWALE!';
    const completionLine = isTakeaway
        ? `Your order *#${shortId}* has been collected from our counter. We hope you enjoy your meal! 🍽️`
        : `Your steaming hot meal from *Littiwale* (Order *#${shortId}*) has been delivered! 🍽️`;

    const includePin = Boolean(options.includePin && String(options.pin || '').trim());
    const pin = String(options.pin || '').trim();
    const accountPhone = String(options.loginPhone || order.customerPhone || order.whatsappPhone || '').replace(/\D/g, '').slice(-10);

    const reorderBlock = includePin
        ? `🍴 *Order Again Directly on Website:*\n` +
          `🌐 Website: ${baseUrl}\n` +
          `📱 Login Mobile: ${accountPhone}\n` +
          `🔑 Login PIN: *${pin}*\n` +
          `👉 Login Link: ${baseUrl}/login.html\n` +
          `Next time aap seedha website par apne Mobile Number aur is PIN se login karke fast direct order & live track kar sakte hain!`
        : `🍴 *Order Again:*\n` +
          `🌐 ${baseUrl}`;

    return `🎉 *${completionTitle}* ❤️\n\n` +
        `Dear *${custName}*,\n` +
        `${completionLine}\n\n` +
        `We hope you enjoy every authentic bite of our food! 🔥\n\n` +
        `⭐ *Rate Your Experience:*\n` +
        `Loved our food & service? Please take 10 seconds to give Littiwale a 5-star Google review:\n` +
        `👉 https://g.page/r/CYlrxD6jO24cEAE/review\n\n` +
        `${reorderBlock}\n\n` +
        `Thank you once again & see you soon!\n` +
        `*— Team Littiwale Barbil*`;
};

window.openThankYouWhatsAppChoiceModal = function(orderId = null, targetPhoneOverride = '') {
    const orders = window.cachedOrders || [];
    const order = (orderId
        ? orders.find(o => String(o._id) === String(orderId) || String(o.id) === String(orderId) || String(o._id).slice(-6).toUpperCase() === String(orderId).toUpperCase())
        : null) || window.currentWhatsAppOrder || window.currentSelectedOrder || window.currentDispatchOrder;

    if (!order || !order._id) {
        window.showAdminToast('Order details not found', 'error');
        return;
    }

    const cleanWaPhone = String(targetPhoneOverride || order.whatsappPhone || order.customerPhone || '').replace(/\D/g, '').slice(-10);
    if (!cleanWaPhone || cleanWaPhone.length !== 10) {
        window.showAdminToast('Customer phone number unavailable', 'warning');
        return;
    }

    const accountPhone = String(order.customerPhone || cleanWaPhone).replace(/\D/g, '').slice(-10);
    const shortId = String(order._id).slice(-6).toUpperCase();
    const custName = order.customerName || 'Foodie';

    let modal = document.getElementById('thank-you-whatsapp-choice-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'thank-you-whatsapp-choice-modal';
        modal.className = 'modal hidden';
        modal.style.zIndex = '99999';
        modal.innerHTML = `
            <div class="modal-content" style="max-width:450px; padding:22px; background:#12131a; border:1.5px solid rgba(245,158,11,0.4); border-radius:16px; color:#fff;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                    <h3 style="margin:0; font-size:1.08rem; font-weight:900; color:#fbbf24;">🎉 Send Thank You on WhatsApp</h3>
                    <button type="button" class="modal-close-btn" onclick="window.closeModal('thank-you-whatsapp-choice-modal')">✕</button>
                </div>
                <div id="tywa-cust-meta" style="font-size:12.5px; color:#cbd5e1; margin-bottom:14px; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.08); border-radius:10px; padding:9px 12px;"></div>
                <div style="font-size:11.5px; font-weight:800; color:#94a3b8; text-transform:uppercase; letter-spacing:0.5px; margin-bottom:8px;">Choose Thank You Message Format</div>
                <div style="display:flex; flex-direction:column; gap:9px; margin-bottom:16px;">
                    <label id="tywa-card-without-pin" style="display:flex; align-items:flex-start; gap:10px; padding:11px 12px; border-radius:11px; border:1.5px solid #25d366; background:rgba(37,211,102,0.1); cursor:pointer;">
                        <input type="radio" name="tywa-pin-mode" value="without_pin" checked style="margin-top:3px; accent-color:#25d366;">
                        <div>
                            <div style="font-weight:800; font-size:13px; color:#4ade80;">Without PIN (Default)</div>
                            <div style="font-size:11.5px; color:#cbd5e1; margin-top:2px;">Thank You + 5★ Google Review + Website link (No Login PIN shared)</div>
                        </div>
                    </label>
                    <label id="tywa-card-with-pin" style="display:flex; align-items:flex-start; gap:10px; padding:11px 12px; border-radius:11px; border:1px solid rgba(255,255,255,0.12); background:rgba(255,255,255,0.03); cursor:pointer;">
                        <input type="radio" name="tywa-pin-mode" value="with_pin" style="margin-top:3px; accent-color:#f59e0b;">
                        <div>
                            <div style="font-weight:800; font-size:13px; color:#fbbf24;">🔑 With Login PIN</div>
                            <div style="font-size:11.5px; color:#cbd5e1; margin-top:2px;">Includes customer's Mobile + 4-Char Login PIN & guide to order directly next time</div>
                        </div>
                    </label>
                </div>
                <div style="display:flex; flex-direction:column; gap:8px;">
                    <button type="button" id="tywa-send-btn" class="btn btn-primary" style="width:100%; background:#16a34a; border:none; font-weight:800; padding:12px;">
                        📲 Send Thank You (Without PIN)
                    </button>
                    <button type="button" id="tywa-copy-btn" class="btn btn-secondary" style="width:100%; border:1px solid rgba(37,211,102,0.35); color:#86efac; font-weight:700;">
                        📋 Copy Message (Emoji-Safe)
                    </button>
                    <button type="button" class="btn btn-secondary" style="width:100%;" onclick="window.closeModal('thank-you-whatsapp-choice-modal')">Cancel</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
    }

    const metaEl = document.getElementById('tywa-cust-meta');
    if (metaEl) {
        metaEl.innerHTML = `<strong>${window.escapeAdminOrderHtml(custName)}</strong> • Order <strong>#${shortId}</strong><br><span style="color:#86efac;">WhatsApp: +91 ${cleanWaPhone}</span>`;
    }

    const withoutRadio = modal.querySelector('input[name="tywa-pin-mode"][value="without_pin"]');
    const withRadio = modal.querySelector('input[name="tywa-pin-mode"][value="with_pin"]');
    const withoutCard = document.getElementById('tywa-card-without-pin');
    const withCard = document.getElementById('tywa-card-with-pin');
    const sendBtn = document.getElementById('tywa-send-btn');

    const syncOptionVisuals = () => {
        const usePin = Boolean(withRadio && withRadio.checked);
        if (withoutCard) {
            withoutCard.style.border = usePin ? '1px solid rgba(255,255,255,0.12)' : '1.5px solid #25d366';
            withoutCard.style.background = usePin ? 'rgba(255,255,255,0.03)' : 'rgba(37,211,102,0.1)';
        }
        if (withCard) {
            withCard.style.border = usePin ? '1.5px solid #f59e0b' : '1px solid rgba(255,255,255,0.12)';
            withCard.style.background = usePin ? 'rgba(245,158,11,0.12)' : 'rgba(255,255,255,0.03)';
        }
        if (sendBtn && !sendBtn.disabled) {
            sendBtn.textContent = usePin ? '🔑 Send Thank You + Login PIN' : '📲 Send Thank You (Without PIN)';
            sendBtn.style.background = usePin ? '#d97706' : '#16a34a';
        }
    };

    // Always default to Without PIN each time modal opens
    if (withoutRadio) withoutRadio.checked = true;
    if (withRadio) withRadio.checked = false;
    if (sendBtn) sendBtn.disabled = false;
    syncOptionVisuals();

    if (withoutRadio) withoutRadio.onchange = syncOptionVisuals;
    if (withRadio) withRadio.onchange = syncOptionVisuals;

    if (sendBtn) {
        sendBtn.onclick = async () => {
            const includePin = Boolean(withRadio && withRadio.checked);
            let customerPin = '';

            if (includePin) {
                sendBtn.disabled = true;
                sendBtn.textContent = '⏳ Fetching Login PIN...';
                try {
                    const pinRes = await apiCall(`/customers/${encodeURIComponent(accountPhone)}/login-pin?name=${encodeURIComponent(custName)}`);
                    if (!pinRes || !pinRes.success || !pinRes.pin) {
                        throw new Error((pinRes && pinRes.error) || 'Could not fetch customer PIN');
                    }
                    customerPin = String(pinRes.pin).trim();
                } catch (err) {
                    sendBtn.disabled = false;
                    syncOptionVisuals();
                    window.showAdminToast(`Could not fetch PIN: ${err.message}`, 'error');
                    return;
                } finally {
                    sendBtn.disabled = false;
                    syncOptionVisuals();
                }
            }

            const msg = window.buildCustomerDeliveredWhatsAppMessage(order, {
                includePin,
                pin: customerPin,
                loginPhone: accountPhone
            });
            window.openWhatsAppMessage(`91${cleanWaPhone}`, msg);
            if (typeof window.closeModal === 'function') {
                window.closeModal('thank-you-whatsapp-choice-modal');
            } else {
                modal.classList.add('hidden');
            }
            window.showAdminToast(
                includePin
                    ? `🔑 "Thank You + Login PIN" WhatsApp opened for ${custName}!`
                    : `📲 "Thank You & Review" note opened for ${custName}!`,
                'success'
            );
        };
    }

    const copyBtn = document.getElementById('tywa-copy-btn');
    if (copyBtn) {
        copyBtn.onclick = async () => {
            const includePin = Boolean(withRadio && withRadio.checked);
            let customerPin = '';
            if (includePin) {
                const authPin = sessionStorage.getItem('adminPin') || localStorage.getItem('adminPin') || '1234';
                try {
                    const res = await fetch(`${API_URL}/customers/lookup-pin?phone=${encodeURIComponent(accountPhone)}`, {
                        headers: { 'x-admin-pin': authPin, 'x-pin': authPin }
                    });
                    const pinData = await res.json().catch(() => ({}));
                    if (res.ok && pinData.pin) customerPin = String(pinData.pin).trim();
                } catch (_) {}
            }
            const msg = window.buildCustomerDeliveredWhatsAppMessage(order, {
                includePin,
                pin: customerPin,
                loginPhone: accountPhone
            });
            await window.copyWhatsAppMessageText(msg, 'Thank You message');
        };
    }

    if (typeof window.openModal === 'function') {
        window.openModal('thank-you-whatsapp-choice-modal');
    } else {
        modal.classList.remove('hidden');
    }
};

window.sendCustomerDeliveredWhatsApp = function(orderId) {
    window.openThankYouWhatsAppChoiceModal(orderId);
};

// ==========================================================================
// 💬 UNIVERSAL WHATSAPP ACTION SHEET & TEMPLATE MESSAGING SYSTEM
// ==========================================================================
window.currentWhatsAppOrder = null;

window.openWhatsAppQuickModal = function(orderId = null) {
    let order = null;
    if (orderId) {
        order = (window.cachedOrders || []).find(o => String(o._id) === String(orderId) || String(o._id).slice(-6).toUpperCase() === String(orderId).toUpperCase());
    }
    if (!order) {
        order = window.currentSelectedOrder || window.currentDispatchOrder;
    }

    if (!order || !order._id) {
        window.showAdminToast('Order details not found', 'error');
        return;
    }

    window.currentWhatsAppOrder = order;
    const shortId = String(order._id).slice(-6).toUpperCase();
    const custName = order.customerName || 'Customer';
    const targetPhone = order.whatsappPhone || order.customerPhone || '';
    const cleanPhone = String(targetPhone).replace(/\D/g, '').slice(-10);
    const status = (order.status || 'pending').toLowerCase();

    // Populate Header Info
    const titleEl = document.getElementById('wa-modal-order-title');
    if (titleEl) titleEl.textContent = `Order #${shortId}`;

    const custInfoEl = document.getElementById('wa-modal-cust-info');
    if (custInfoEl) custInfoEl.textContent = `${custName} • +91 ${cleanPhone || 'N/A'}`;

    const targetPhoneInput = document.getElementById('wa-target-phone');
    if (targetPhoneInput) {
        targetPhoneInput.value = cleanPhone;
        targetPhoneInput.focus();
        targetPhoneInput.select();
    }

    const statusBadgeEl = document.getElementById('wa-modal-status-badge');
    if (statusBadgeEl) {
        statusBadgeEl.textContent = window.getAdminOrderStatusLabel(order);
        statusBadgeEl.className = `badge ${status === 'delivered' ? 'badge-open' : (status === 'cancelled' ? 'badge-closed' : (status === 'accepted' || status === 'confirmed' ? 'badge-active' : (status === 'dispatched' ? 'badge-info' : 'badge-new')))}`;
    }

    openModal('order-whatsapp-action-modal');
};

window.executeWhatsAppAction = function(actionType) {
    const order = window.currentWhatsAppOrder || window.currentSelectedOrder || window.currentDispatchOrder;
    if (!order || !order._id) {
        window.showAdminToast('No order selected', 'error');
        return;
    }

    const shortId = String(order._id).slice(-6).toUpperCase();
    const custName = order.customerName || 'Customer';
    const targetPhoneInput = document.getElementById('wa-target-phone');
    const selectedPhone = targetPhoneInput?.value || order.whatsappPhone || order.customerPhone || '';
    const cleanPhone = String(selectedPhone).replace(/\D/g, '').slice(-10);

    if (actionType === 'kitchen') {
        const recipient = document.querySelector('input[name="wa-kitchen-recipient"]:checked')?.value;
        if (!recipient) {
            window.showAdminToast('Please select a kitchen WhatsApp number', 'warning');
            return;
        }

        const isTakeawayOrder = ['takeaway', 'pickup'].includes(String(order.orderType || '').toLowerCase());
        const orderTypeLabel = isTakeawayOrder ? 'SELF PICKUP' : (String(order.orderType || 'delivery').toUpperCase());
        const customerPhone = String(order.whatsappPhone || order.customerPhone || '').replace(/\D/g, '').slice(-10);
        const customerAddress = order.customerAddress || order.deliveryAddress || order.address || 'ADDRESS NOT PROVIDED';
        const assignedRider = order.deliveryBoy || order.assignedDeliveryBoy;
        const riderDetails = assignedRider?.name || assignedRider?.phone
            ? `*🛵 Delivery Boy:* ${assignedRider.name || 'Not provided'}\n*📞 Delivery Boy Phone:* ${assignedRider.phone || 'Not provided'}\n`
            : '';
        const kitchenItems = (order.items || []).map(item => `• ${item.quantity || 1}x ${item.name} (₹${item.subtotal || (Number(item.price || 0) * Number(item.quantity || 1))})`).join('\n') || '• Order Items';
        const kitchenSubtotal = Number(order.subtotal || order.finalTotal || 0);
        const kitchenDeliveryCharge = isTakeawayOrder ? 0 : Number(order.deliveryCharge || 0);
        const kitchenDiscount = Number(order.discount || 0);
        const kitchenPayment = window.getStoredOrderPaymentDetails(order);
        const lastPayment = Array.isArray(order.paymentTransactions) ? order.paymentTransactions.at(-1) : null;
        const recordedMethod = String(lastPayment?.method || '').toUpperCase();
        const kitchenMethod = recordedMethod || order.paymentMethod || 'Payment method not recorded';
        const kitchenPaymentStatus = kitchenPayment.status === 'paid'
            ? `PAID IN FULL — ₹${kitchenPayment.paid} ✅ (${kitchenMethod})`
            : kitchenPayment.paid > 0
                ? `PARTIALLY PAID — ₹${kitchenPayment.paid} received | ₹${kitchenPayment.due} due (${kitchenMethod})`
                : `NOT PAID — ₹${kitchenPayment.due} due (${order.paymentMethod || 'COD'})`;
        const kitchenMessage = `*🍳 NEW ORDER FOR KITCHEN — LITTIWALE BARBIL*\n\n` +
            `*🧾 Order No.:* #${shortId}\n` +
            `*📦 Order Type:* ${orderTypeLabel}\n` +
            `*👤 Customer:* ${custName}\n` +
            `*📞 Phone / WhatsApp:* ${customerPhone ? `+91 ${customerPhone}` : 'NOT PROVIDED'}\n` +
            riderDetails +
            (isTakeawayOrder
                ? `*📍 Pickup:* Littiwale Cloud Kitchen, Ward No. 7, Punjabi Para, Barbil\n\n`
                : `*📍 Delivery Address:* ${customerAddress}\n\n`) +
            `*📋 Order Items:*\n${kitchenItems}\n\n` +
            `*💰 BILL & PAYMENT:*\n` +
            `• Food Subtotal: ₹${kitchenSubtotal}\n` +
            (kitchenDiscount > 0 ? `• Discount: -₹${kitchenDiscount}\n` : '') +
            (isTakeawayOrder ? `• Delivery Charge: ₹0 (Self Pickup)\n` : `• Delivery Charge: ₹${kitchenDeliveryCharge}\n`) +
            `*Grand Total: ₹${kitchenPayment.total}*\n` +
            `*Payment:* ${kitchenPaymentStatus}\n\n` +
            `Please prepare this order. Customer and order details are included for any further handoff.\n\n` +
            `*— Littiwale Orders Desk*`;

        window.openWhatsAppMessage(recipient, kitchenMessage);
        closeModal('order-whatsapp-action-modal');
        window.showAdminToast(`Kitchen order message opened for #${shortId}`, 'success');
        return;
    }

    if (!/^\d{10}$/.test(cleanPhone)) {
        window.showAdminToast('Please enter a valid 10-digit WhatsApp number', 'warning');
        if (targetPhoneInput) {
            targetPhoneInput.focus();
            targetPhoneInput.select();
        }
        return;
    }

    order.whatsappPhone = cleanPhone;

    const isTakeaway = (order.orderType === 'takeaway');
    const itemsList = (order.items || []).map(it => window.formatAdminWaOrderItem(it)).join('\n') || '• Order Items';
    const subtotal = Number(order.subtotal || order.finalTotal || 0);
    const delCharge = Number(order.deliveryCharge || 0);
    const discount = Number(order.discount || 0);
    const finalTotal = Number(order.finalTotal || order.subtotal || 0);
    const estTime = order.estimatedTime || (isTakeaway ? '15-20 mins' : '25-35 mins');

    const baseUrl = typeof window.getFrontendBaseUrl === 'function' ? window.getFrontendBaseUrl() : 'https://littiwale.co.in';
    const trackingLink = `${baseUrl}/track.html?id=${order._id}`;

    let msg = '';

    if (actionType === 'direct') {
        window.openWhatsAppMessage(`91${cleanPhone}`);
        closeModal('order-whatsapp-action-modal');
        window.showAdminToast(`💬 Direct WhatsApp chat opened for ${custName}!`, 'success');
        return;
    }

    if (actionType === 'confirmed') {
        const orderTypeHeader = isTakeaway ? '*🛍️ TAKEAWAY ORDER CONFIRMED — LITTIWALE BARBIL*' : '*✅ ORDER CONFIRMED — LITTIWALE BARBIL*';
        const locationInfo = isTakeaway 
            ? `*📍 Pickup Location:* ${window.CLOUD_KITCHEN_PICKUP_ADDRESS}\n*🗺️ Google Maps Directions:* ${window.CLOUD_KITCHEN_MAP_URL}\n*⏱️ Ready for Pickup in:* ${estTime}` 
            : `*📍 Delivery Address:* ${order.customerAddress || order.deliveryAddress || order.address || 'ADDRESS NOT PROVIDED - CALL CUSTOMER BEFORE DISPATCH'}\n*⏱️ Estimated Delivery:* ${estTime}`;

            const payment = window.getStoredOrderPaymentDetails(order);
            const paymentNote = payment.status === 'paid' ? `Paid ₹${payment.paid} ✅` : `₹${payment.due} due (${order.paymentMethod || 'COD'})`;

        msg = `${orderTypeHeader}\n\n` +
              `Hi *${custName}*,\n` +
              `Thank you! Your order *#${shortId}* has been accepted and is now cooking fresh in our kitchen! 👨‍🍳🔥\n\n` +
              `${locationInfo}\n\n` +
              `*📋 Order Items:*\n${itemsList}\n\n` +
              `*💰 Bill Breakdown:*\n` +
              `• Food Items Subtotal: ₹${subtotal}\n` +
              (discount > 0 ? `• Discount: -₹${discount}\n` : '') +
              (isTakeaway ? `• Delivery Charge: ₹0 (Self Pickup)\n` : `• Delivery Charge: ₹${delCharge}\n`) +
              `*👉 Grand Total Payable: ₹${finalTotal} (${paymentNote})*\n\n` +
              `*🔴 Live Tracking Link:* ${trackingLink}\n\n` +
              (isTakeaway ? `We look forward to serving you at our counter. See you shortly! ❤️\n*— Team Littiwale Barbil*` : `We will notify you the moment your food is out for delivery! ❤️\n*— Team Littiwale Barbil*`);
    } else if (actionType === 'dispatch') {
        if (isTakeaway) {
            window.sendTakeawayReadyWhatsApp(order._id);
            closeModal('order-whatsapp-action-modal');
            return;
        }
        const riderName = order.deliveryBoy?.name || order.assignedDeliveryBoy?.name || order.deliveryBoyName || 'Littiwale Direct Delivery';
        const rawRiderPhone = order.deliveryBoy?.phone || order.assignedDeliveryBoy?.phone || order.deliveryBoyPhone || '';
        const riderPhone = String(rawRiderPhone).replace(/\D/g, '').slice(-10);
        if (!/^\d{10}$/.test(riderPhone)) {
            window.showAdminToast('Rider contact is unavailable. Assign a rider with a valid phone first.', 'warning');
            return;
        }

        const bill = window.formatAdminWaBillBreakdown(order);
        msg = `🛵 *YOUR FOOD IS ON THE WAY! — LITTIWALE BARBIL*\n\n` +
              `Hi *${custName}*,\n` +
              `Great news! Your order *#${shortId}* has been freshly packed and is out for delivery! 💨\n\n` +
              `*🛵 Delivery Contact:* *${riderName}*\n` +
              `*📞 Phone Number:* +91 ${riderPhone}\n\n` +
              `*📍 Delivery Address:* ${order.customerAddress || order.deliveryAddress || order.address || 'ADDRESS NOT PROVIDED - CALL CUSTOMER BEFORE DISPATCH'}\n\n` +
              `${bill.text}\n\n` +
              `*🔴 Live Track Your Order:* ${trackingLink}\n\n` +
              `For any delivery assistance, please feel free to call our delivery contact directly. Thank you for choosing *Littiwale*! ❤️\n` +
              `*— Team Littiwale Barbil*`;
    } else if (actionType === 'delivered') {
        closeModal('order-whatsapp-action-modal');
        window.openThankYouWhatsAppChoiceModal(order._id, cleanPhone);
        return;
    } else if (actionType === 'cancelled') {
        const cancelReason = order.cancelReason || 'Kitchen temporarily overloaded / Item out of stock';
        msg = `*❌ ORDER CANCELLATION UPDATE — LITTIWALE BARBIL*\n\n` +
              `Dear *${custName}*,\n` +
              `We regret to inform you that your order *#${shortId}* could not be processed at this time.\n\n` +
              `*Reason:* ${cancelReason}\n\n` +
              `We sincerely apologize for the inconvenience caused. If you have already completed an online payment, our team will initiate your refund promptly.\n\n` +
              `For any queries or direct assistance, please reply to this WhatsApp message. Thank you for your understanding! 🙏\n` +
              `*— Team Littiwale Barbil*`;
    }

    if (msg) {
        window.openWhatsAppMessage(`91${cleanPhone}`, msg);
        closeModal('order-whatsapp-action-modal');
        window.showAdminToast(`📲 WhatsApp message opened for ${custName}!`, 'success');
    }
};

window.saveDeliveryBoyAssignment = async function() {
    const order = window.currentDispatchOrder;
    if (!order || !order._id) return;

    const rider = window.getSelectedDispatchRider();
    const storedPayment = window.getStoredOrderPaymentDetails(order);
    const payment = window.getDispatchPaymentDetails(order);
    if (!payment) return;
    const riderEarning = Math.max(0, Number(document.getElementById('dispatch-rider-earning')?.value || order.deliveryCharge || 0));
    const authPin = sessionStorage.getItem('adminPin') || localStorage.getItem('adminPin') || '1234';

    try {
        if (payment.paid > storedPayment.paid) {
            const paymentResponse = await fetch(`${API_URL}/orders/${order._id}/payments`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-admin-pin': authPin, 'x-pin': authPin },
                body: JSON.stringify({
                    amount: payment.paid - storedPayment.paid,
                    method: document.getElementById('dispatch-payment-method')?.value || 'cash',
                    note: 'Received before rider assignment',
                    collectedByStore: true
                })
            });
            const paymentResult = await paymentResponse.json().catch(() => ({}));
            if (!paymentResponse.ok) throw new Error(paymentResult.error || 'Could not save the advance payment');
            Object.assign(order, paymentResult, { paymentCollectedByStore: true });
        }

        const res = await fetch(`${API_URL}/orders/${order._id}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'x-admin-pin': authPin,
                'x-pin': authPin
            },
            body: JSON.stringify({
                riderEmail: rider.email || '',
                deliveryBoy: {
                    id: rider.id,
                    name: rider.name,
                    phone: String(rider.phone || '').replace(/\D/g, '').slice(-10),
                    earning: riderEarning
                }
            })
        });

        if (res.ok) {
            const shortId = String(order._id).slice(-6).toUpperCase();
            order.deliveryBoy = { id: rider.id, name: rider.name, phone: rider.phone, earning: riderEarning };
            window.currentDispatchOrder = order;
            window.showAdminToast(`🛵 Rider ${rider.name} assigned to Order #${shortId}!`, 'success');
            window.sendDeliveryBoyDispatchWhatsApp();
            closeModal('order-dispatch-modal');
            window.fetchAndRenderOrders();
        } else {
            const errorPayload = await res.json().catch(() => ({}));
            window.showAdminToast(errorPayload.error || 'Failed to assign delivery boy. Please verify Admin PIN.', 'error');
        }
    } catch(e) {
        console.error('Delivery boy assignment error:', e);
        window.showAdminToast('Error assigning delivery boy', 'error');
    }
};

window.markOrderDispatched = async function(orderId) {
    const order = (window.cachedOrders || []).find(item => String(item._id) === String(orderId)) || window.currentSelectedOrder;
    if (!order || !order._id) return;

    const assignedRider = order.deliveryBoy || order.assignedDeliveryBoy;
    if (!assignedRider?.name || !assignedRider?.phone) {
        window.showAdminToast('Pehle delivery boy assign karein', 'warning');
        return;
    }

    window.currentDispatchOrder = order;
    const authPin = sessionStorage.getItem('adminPin') || localStorage.getItem('adminPin') || '1234';
    try {
        const res = await fetch(`${API_URL}/orders/${order._id}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'x-admin-pin': authPin,
                'x-pin': authPin
            },
            body: JSON.stringify({ status: 'dispatched' })
        });

        if (res.ok) {
            window.showAdminToast(`📦 Order #${String(order._id).slice(-6).toUpperCase()} marked dispatched!`, 'success');
            if (order.orderType && String(order.orderType).toLowerCase() === 'takeaway') {
                window.sendTakeawayReadyWhatsApp(order._id);
            } else {
                window.sendCustomerDispatchWhatsApp();
            }
            closeModal('order-quick-modal');
            closeModal('order-confirm-modal');
            window.fetchAndRenderOrders();
        } else {
            const errorPayload = await res.json().catch(() => ({}));
            window.showAdminToast(errorPayload.error || 'Failed to mark order dispatched.', 'error');
        }
    } catch (e) {
        console.error('Dispatch status error:', e);
        window.showAdminToast('Error marking order dispatched', 'error');
    }
};

window.selectRejectReason = function(reasonText, btnEl) {
    const input = document.getElementById('ord-reject-reason-input');
    if (input) input.value = reasonText;
    
    // Update active style on chips
    const chips = document.querySelectorAll('#reject-reason-chips .chip-btn');
    chips.forEach(c => {
        c.style.background = 'rgba(255,255,255,0.05)';
        c.style.color = '#cbd5e1';
        c.style.borderColor = 'rgba(255,255,255,0.1)';
    });
    if (btnEl) {
        btnEl.style.background = 'rgba(239,68,68,0.15)';
        btnEl.style.color = '#fca5a5';
        btnEl.style.borderColor = 'rgba(239,68,68,0.3)';
    }
};

window.cancelOrderPrompt = function(orderId = null) {
    let order = null;
    if (orderId) {
        order = (window.cachedOrders || []).find(o => String(o._id) === String(orderId) || String(o._id).slice(-6).toUpperCase() === String(orderId).toUpperCase());
    } else {
        order = window.currentSelectedOrder;
    }

    if (!order || !order._id) {
        window.showAdminToast('Order not found', 'error');
        return;
    }
    if (['dispatched', 'delivered', 'cancelled'].includes(String(order.status || '').toLowerCase())) {
        window.showAdminToast('Orders can only be cancelled before the rider starts delivery', 'warning');
        return;
    }

    window.currentRejectOrder = order;
    const shortId = String(order._id).slice(-6).toUpperCase();
    
    const titleEl = document.getElementById('ord-reject-modal-title');
    if (titleEl) titleEl.textContent = `Reject / Cancel Order #${shortId}`;
    
    const subEl = document.getElementById('ord-reject-modal-subtitle');
    if (subEl) subEl.textContent = `Customer: ${order.customerName || 'Guest'} (${order.customerPhone || 'N/A'})`;

    const idInput = document.getElementById('ord-reject-order-id');
    if (idInput) idInput.value = order._id;

    // Reset default reason
    const reasonInput = document.getElementById('ord-reject-reason-input');
    if (reasonInput) reasonInput.value = '🍳 Kitchen at maximum capacity / heavy rush';

    openModal('order-reject-modal');
};

window.executeOrderCancellation = async function() {
    const order = window.currentRejectOrder;
    if (!order || !order._id) {
        window.showAdminToast('No order selected', 'error');
        return;
    }

    const shortId = String(order._id).slice(-6).toUpperCase();
    const reasonInput = document.getElementById('ord-reject-reason-input');
    const reason = (reasonInput?.value || 'Kitchen at maximum capacity').trim();
    const notifyWa = document.getElementById('ord-reject-notify-wa')?.checked || false;

    const authPin = sessionStorage.getItem('adminPin') || localStorage.getItem('adminPin') || '1234';

    try {
        const res = await fetch(`${API_URL}/orders/${order._id}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'x-admin-pin': authPin,
                'x-pin': authPin
            },
            body: JSON.stringify({ 
                status: 'cancelled',
                cancelReason: reason
            })
        });

        if (res.ok) {
            closeModal('order-reject-modal');
            closeModal('order-confirm-modal');
            closeModal('order-quick-modal');
            window.showAdminToast(`❌ Order #${shortId} Rejected`, 'warning', 'Order Cancelled');
            window.fetchAndRenderOrders();

            // Send polite cancellation notice to customer via WhatsApp if checked
            if (notifyWa) {
                const targetPhone = order.whatsappPhone || order.customerPhone || '';
                const rawPhone = String(targetPhone).replace(/\D/g, '');
                const cleanPhone = rawPhone.length > 10 ? rawPhone.slice(-10) : rawPhone;

                if (cleanPhone) {
                    const cancelMsg = `*❌ ORDER CANCELLATION UPDATE — LITTIWALE BARBIL*\n\n` +
                                      `Dear *${order.customerName || 'Customer'}*,\n` +
                                      `We regret to inform you that your order *#${shortId}* could not be accepted at this time.\n\n` +
                                      `*Reason:* ${reason}\n\n` +
                                      `We sincerely apologize for the inconvenience caused. If you have already completed an online payment, our team will initiate your refund promptly.\n\n` +
                                      `For any queries or direct assistance, please reply to this WhatsApp message. Thank you for your understanding! 🙏`;

                    window.openWhatsAppMessage(`91${cleanPhone}`, cancelMsg);
                }
            }
        } else {
            const errorPayload = await res.json().catch(() => ({}));
            window.showAdminToast(errorPayload.error || 'Failed to cancel order. Please verify Admin PIN.', 'error');
        }
    } catch(e) {
        console.error('Cancel order error:', e);
        window.showAdminToast('Error cancelling order', 'error');
    }
};

window.confirmDeleteOrder = function(orderId, orderShortId) {
    if (!orderId) return;
    const modal = document.getElementById('order-delete-confirm-modal');
    if (modal) {
        const idInput = document.getElementById('delete-order-target-id');
        const labelEl = document.getElementById('delete-order-target-label');
        if (idInput) idInput.value = orderId;
        if (labelEl) labelEl.textContent = `Order ${orderShortId || ''}`;
        modal.classList.add('active');
        modal.classList.remove('hidden');
        modal.style.display = 'flex';
    } else {
        if (confirm(`Permanently delete order ${orderShortId || ''} from database?`)) {
            window.deleteOrderPermanently(orderId);
        }
    }
};

window.executePermanentDelete = function() {
    const id = document.getElementById('delete-order-target-id')?.value;
    if (id) {
        window.deleteOrderPermanently(id);
        closeModal('order-delete-confirm-modal');
    }
};

window.deleteOrderPermanently = async function(orderId) {
    if (!orderId) return;
    const authPin = sessionStorage.getItem('adminPin') || localStorage.getItem('adminPin') || '1234';
    try {
        const res = await fetch(`${API_URL}/orders/${orderId}`, {
            method: 'DELETE',
            headers: {
                'Content-Type': 'application/json',
                'x-admin-pin': authPin,
                'x-pin': authPin
            }
        });
        if (res.ok) {
            window.showAdminToast('Order permanently deleted from database', 'info');
            closeModal('order-confirm-modal');
            closeModal('order-reject-modal');
            closeModal('order-delete-confirm-modal');
            window.fetchAndRenderOrders();
        } else {
            window.showAdminToast('Failed to delete order', 'error');
        }
    } catch(e) {
        window.showAdminToast('Error deleting order', 'error');
    }
};

window.quickUpdateOrderStatus = async function(newStatus) {
    const order = window.currentSelectedOrder;
    if (!order || !order._id) return;
    const authPin = sessionStorage.getItem('adminPin') || localStorage.getItem('adminPin') || '1234';

    try {
        const res = await fetch(`${API_URL}/orders/${order._id}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'x-admin-pin': authPin,
                'x-pin': authPin
            },
            body: JSON.stringify({ status: newStatus })
        });

        if (res.ok) {
            window.showAdminToast(`Order status updated to: ${newStatus.toUpperCase()}`, 'success');
            closeModal('order-confirm-modal');
            window.fetchAndRenderOrders();
        } else {
            window.showAdminToast('Failed to update status', 'error');
        }
    } catch(e) {
        window.showAdminToast('Error updating status', 'error');
    }
};

// ==========================================================================
// PROGRESSIVE WEB APP (PWA) SERVICE WORKER & INSTALLATION CONTROLLER
// ==========================================================================
let deferredPwaPrompt = null;

if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js')
            .then(reg => console.log('✅ Littiwale Admin PWA Service Worker Registered:', reg.scope))
            .catch(err => console.warn('PWA SW Register warning:', err));
    });
}

function triggerAdminPwaInstall() {
    if (deferredPwaPrompt) {
        deferredPwaPrompt.prompt();
        deferredPwaPrompt.userChoice.then(({ outcome }) => {
            if (outcome === 'accepted') {
                window.showAdminToast('Admin App Installed Successfully! 📲', 'success');
            }
            deferredPwaPrompt = null;
        });
    } else {
        if (typeof window.showAdminToast === 'function') {
            window.showAdminToast('Tap Menu (⋮) in Chrome and select "Install App" or "Add to Home Screen"', 'info');
        } else {
            alert('Tap Menu (⋮) in Chrome and select "Install App" or "Add to Home Screen"');
        }
    }
}

window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPwaPrompt = e;
    const stripBtn = document.getElementById('pwa-strip-install-btn');
    if (stripBtn) stripBtn.onclick = triggerAdminPwaInstall;
    const sidebarBtn = document.getElementById('pwa-install-btn');
    if (sidebarBtn) sidebarBtn.onclick = triggerAdminPwaInstall;
});

document.addEventListener('DOMContentLoaded', () => {
    const stripBtn = document.getElementById('pwa-strip-install-btn');
    if (stripBtn) stripBtn.addEventListener('click', triggerAdminPwaInstall);
    const sidebarBtn = document.getElementById('pwa-install-btn');
    if (sidebarBtn) sidebarBtn.addEventListener('click', triggerAdminPwaInstall);

    if (typeof window.loadHeroCmsSettings === 'function') {
        window.loadHeroCmsSettings();
    }
});

window.addEventListener('appinstalled', () => {
    console.log('✅ Littiwale Admin PWA Installed Successfully');
    window.showAdminToast('Admin App Installed on Device! 📲', 'success');
});

// ==========================================================================
// ADMIN DIRECT / POS ORDER CREATION CONTROLLER
// ==========================================================================
let adminOrderSelectedItems = [];
let adminOrderPhoneDebounceTimer = null;
let adminOrderCustomItemSequence = 0;
let currentAdminOrderType = 'delivery';
let currentAdminOrderPayment = 'COD';

window.escapeAdminOrderHtml = function(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[character]);
};

window.openCreateOrderModal = async function() {
    // 1. Reset state
    adminOrderSelectedItems = [];
    currentAdminOrderType = 'delivery';
    currentAdminOrderPayment = 'COD';
    
    // 2. Reset fields
    const phoneInput = document.getElementById('create-order-phone');
    const nameInput = document.getElementById('create-order-name');
    const emailInput = document.getElementById('create-order-email');
    const addressInput = document.getElementById('create-order-address');
    const landmarkInput = document.getElementById('create-order-landmark');
    const notesInput = document.getElementById('create-order-notes');
    const phoneStatus = document.getElementById('create-order-phone-status');
    const searchDishInput = document.getElementById('admin-order-search-dish');
    const customNameInput = document.getElementById('admin-order-custom-name');
    const customPriceInput = document.getElementById('admin-order-custom-price');
    const deliveryFeeInput = document.getElementById('admin-order-delivery-fee');
    const discountInput = document.getElementById('admin-order-discount');

    if (phoneInput) phoneInput.value = '';
    if (nameInput) nameInput.value = '';
    if (emailInput) emailInput.value = '';
    if (addressInput) addressInput.value = '';
    if (landmarkInput) landmarkInput.value = '';
    if (notesInput) notesInput.value = '';
    if (searchDishInput) searchDishInput.value = '';
    if (customNameInput) customNameInput.value = '';
    if (customPriceInput) customPriceInput.value = '';
    adminOrderCustomItemSequence = 0;
    if (deliveryFeeInput) deliveryFeeInput.value = '30';
    if (discountInput) discountInput.value = '0';
    if (phoneStatus) {
        phoneStatus.textContent = 'Enter 10-digit number';
        phoneStatus.style.color = '#94a3b8';
    }

    // Reset switches
    window.setAdminOrderType('delivery');
    window.setAdminOrderPayment('COD');

    // Refresh menu on every open so recent edits are reflected in order entry.
    try {
        const res = await fetch(`${API_URL}/menu?fresh=${Date.now()}`, { cache: 'no-store' });
        const data = await res.json();
        window.cachedMenuItems = Array.isArray(data) ? data : (data.items || []);
        try {
            localStorage.setItem('lw_admin_menu_cache', JSON.stringify(window.cachedMenuItems));
        } catch (error) {}
    } catch(e) {
        console.warn('Failed to refresh menu for order modal; using cached menu:', e);
    }

    // Ensure store settings (for live Festive Offer tiers) are loaded before billing preview
    if ((!Array.isArray(cachedStoreSettings) || !cachedStoreSettings.length) && typeof loadStoreSettings === 'function') {
        try { await loadStoreSettings(); } catch(e) {}
    }

    // Populate initial dishes list (first 15 dishes)
    window.renderAdminOrderDishResults(window.cachedMenuItems || []);
    window.renderAdminOrderSelectedItems();
    window.recalcAdminOrderBill();

    // Show modal
    window.openModal('modal-create-order');
};

window.handleAdminOrderPhoneLookup = function(phoneVal) {
    const cleanP = String(phoneVal || '').replace(/\D/g, '').slice(-10);
    const phoneStatus = document.getElementById('create-order-phone-status');
    const spinner = document.getElementById('create-order-phone-spinner');
    
    if (adminOrderPhoneDebounceTimer) clearTimeout(adminOrderPhoneDebounceTimer);

    if (cleanP.length < 10) {
        if (phoneStatus) {
            phoneStatus.textContent = cleanP.length === 0 ? 'Enter 10-digit number' : `Typing (${cleanP.length}/10 digits)...`;
            phoneStatus.style.color = '#94a3b8';
        }
        if (spinner) spinner.style.display = 'none';
        return;
    }

    if (spinner) spinner.style.display = 'block';
    if (phoneStatus) {
        phoneStatus.textContent = '🔍 Checking database...';
        phoneStatus.style.color = '#38bdf8';
    }

    adminOrderPhoneDebounceTimer = setTimeout(async () => {
        try {
            const res = await fetch(`${API_URL}/customers/${cleanP}`);
            const data = await res.json();
            if (spinner) spinner.style.display = 'none';

            if (data && data.exists) {
                if (phoneStatus) {
                    phoneStatus.innerHTML = `✅ Returning Customer: <strong style="color:#4ade80;">${data.name || 'Verified'}</strong>`;
                    phoneStatus.style.color = '#4ade80';
                }
                const nameInput = document.getElementById('create-order-name');
                const emailInput = document.getElementById('create-order-email');
                const addrInput = document.getElementById('create-order-address');
                const lmarkInput = document.getElementById('create-order-landmark');

                if (nameInput && (!nameInput.value || nameInput.value.trim() === '')) {
                    nameInput.value = data.name || '';
                }
                if (emailInput && (!emailInput.value || emailInput.value.trim() === '')) {
                    emailInput.value = data.email || '';
                }
                if (Array.isArray(data.addresses) && data.addresses.length > 0) {
                    const defaultAddr = data.addresses.find(a => a.isDefault) || data.addresses[0];
                    if (addrInput && !addrInput.value) addrInput.value = defaultAddr.address || '';
                    if (lmarkInput && !lmarkInput.value) lmarkInput.value = defaultAddr.landmark || '';
                }
            } else {
                if (phoneStatus) {
                    phoneStatus.textContent = '✨ New Customer (Account will be auto-created)';
                    phoneStatus.style.color = '#fbbf24';
                }
            }
        } catch(err) {
            if (spinner) spinner.style.display = 'none';
            if (phoneStatus) {
                phoneStatus.textContent = '✓ Ready to create';
                phoneStatus.style.color = '#94a3b8';
            }
        }
    }, 350);
};

window.setAdminOrderType = function(type) {
    currentAdminOrderType = type;
    const addrGroup = document.getElementById('admin-order-address-group');
    const labelDelivery = document.getElementById('label-type-delivery');
    const labelTakeaway = document.getElementById('label-type-takeaway');
    const deliveryFeeInput = document.getElementById('admin-order-delivery-fee');

    if (type === 'delivery') {
        if (addrGroup) addrGroup.style.display = 'flex';
        if (labelDelivery) {
            labelDelivery.style.background = 'rgba(234,88,12,0.18)';
            labelDelivery.style.borderColor = '#ea580c';
            labelDelivery.style.color = '#fff';
        }
        if (labelTakeaway) {
            labelTakeaway.style.background = 'rgba(255,255,255,0.03)';
            labelTakeaway.style.borderColor = 'rgba(255,255,255,0.12)';
            labelTakeaway.style.color = '#94a3b8';
        }
        if (deliveryFeeInput && Number(deliveryFeeInput.value) === 0) {
            deliveryFeeInput.value = '30';
        }
    } else {
        if (addrGroup) addrGroup.style.display = 'none';
        if (labelTakeaway) {
            labelTakeaway.style.background = 'rgba(234,88,12,0.18)';
            labelTakeaway.style.borderColor = '#ea580c';
            labelTakeaway.style.color = '#fff';
        }
        if (labelDelivery) {
            labelDelivery.style.background = 'rgba(255,255,255,0.03)';
            labelDelivery.style.borderColor = 'rgba(255,255,255,0.12)';
            labelDelivery.style.color = '#94a3b8';
        }
        if (deliveryFeeInput) {
            deliveryFeeInput.value = '0';
        }
    }
    window.recalcAdminOrderBill();
};

window.setAdminOrderPayment = function(method) {
    currentAdminOrderPayment = method;
    const labelCod = document.getElementById('label-pay-cod');
    const labelOnline = document.getElementById('label-pay-online');

    if (method === 'COD') {
        if (labelCod) {
            labelCod.style.background = 'rgba(245,158,11,0.18)';
            labelCod.style.borderColor = '#f59e0b';
            labelCod.style.color = '#fbbf24';
        }
        if (labelOnline) {
            labelOnline.style.background = 'rgba(255,255,255,0.03)';
            labelOnline.style.borderColor = 'rgba(255,255,255,0.12)';
            labelOnline.style.color = '#94a3b8';
        }
    } else {
        if (labelOnline) {
            labelOnline.style.background = 'rgba(59,130,246,0.18)';
            labelOnline.style.borderColor = '#3b82f6';
            labelOnline.style.color = '#60a5fa';
        }
        if (labelCod) {
            labelCod.style.background = 'rgba(255,255,255,0.03)';
            labelCod.style.borderColor = 'rgba(255,255,255,0.12)';
            labelCod.style.color = '#94a3b8';
        }
    }
};

// ==========================================================================
// INTELLIGENT MENU SEARCH ENGINE (SYNONYMS, MULTI-TOKEN & TYPO TOLERANCE)
// ==========================================================================
const MENU_SYNONYMS = {
    'rice': ['rice', 'chawal', 'bhat', 'basmati', 'fried rice', 'pulao', 'khichdi'],
    'chawal': ['rice', 'chawal', 'bhat', 'basmati'],
    'bhat': ['rice', 'chawal', 'bhat'],
    'extra': ['extra', 'extras', 'addon', 'add-on', 'side', 'sides'],
    'extras': ['extra', 'extras', 'addon', 'add-on', 'side', 'sides'],
    'roti': ['roti', 'chapati', 'paratha', 'naan', 'phulka', 'bread', 'laccha', 'chakuli'],
    'chapati': ['roti', 'chapati', 'paratha', 'phulka'],
    'paratha': ['paratha', 'roti', 'laccha', 'lacha'],
    'pitha': ['pitha', 'chakuli'],
    'dahi': ['dahi', 'curd', 'raita', 'yogurt'],
    'curd': ['dahi', 'curd', 'raita', 'yogurt'],
    'sabzi': ['sabzi', 'curry', 'bhaji', 'tarkari', 'gravy'],
    'paneer': ['paneer', 'panir', 'cheese', 'cottage cheese'],
    'chicken': ['chicken', 'chiken', 'chikn', 'murgh', 'murg', 'nonveg', 'non-veg'],
    'egg': ['egg', 'anda', 'ande', 'omlet', 'omelette', 'nonveg'],
    'litti': ['litti', 'liti', 'sattu', 'chokha'],
    'chokha': ['chokha', 'bharta', 'aloo', 'baingan'],
    'noodles': ['noodles', 'noodle', 'nodles', 'hakka', 'chowmein', 'chow'],
    'drink': ['drink', 'drinks', 'cold drink', 'pepsi', 'coke', 'beverage', 'water'],
    'sweet': ['sweet', 'sweets', 'mithai', 'dessert', 'gulab jamun']
};

function fastLevenshtein(a, b) {
    if (a === b) return 0;
    if (a.length === 0) return b.length;
    if (b.length === 0) return a.length;
    const matrix = [];
    for (let i = 0; i <= b.length; i++) matrix[i] = [i];
    for (let j = 0; j <= a.length; j++) matrix[0][j] = j;
    for (let i = 1; i <= b.length; i++) {
        for (let j = 1; j <= a.length; j++) {
            if (b.charAt(i - 1) === a.charAt(j - 1)) {
                matrix[i][j] = matrix[i - 1][j - 1];
            } else {
                matrix[i][j] = Math.min(matrix[i - 1][j - 1] + 1, matrix[i][j - 1] + 1, matrix[i - 1][j] + 1);
            }
        }
    }
    return matrix[b.length][a.length];
}

window.scoreMenuDish = function(dish, query) {
    if (!query) return 1;
    const q = query.trim().toLowerCase();
    if (!q) return 1;

    const name = (dish.name || '').toLowerCase();
    const cat = (dish.category || '').toLowerCase();
    const desc = (dish.description || '').toLowerCase();
    const kw = (dish.keywords || '').toLowerCase();

    let score = 0;

    // 1. Exact Name match
    if (name === q) score += 200;
    else if (name.startsWith(q)) score += 120;
    else if (name.includes(q)) score += 80;
    else if (fastLevenshtein(name, q) <= (q.length <= 4 ? 1 : 2)) score += 140;

    // 2. Category Match
    if (cat === q) score += 50;
    else if (cat.includes(q)) score += 30;

    // 3. Database Keywords direct match
    if (kw && kw.includes(q)) score += 70;

    const tokens = q.split(/\s+/).filter(Boolean);
    let allTokensMatched = true;

    tokens.forEach(token => {
        let tokenMatched = false;
        if (name.includes(token)) { score += 30; tokenMatched = true; }
        if (cat.includes(token)) { score += 18; tokenMatched = true; }
        if (kw.includes(token)) { score += 25; tokenMatched = true; }
        if (desc.includes(token)) { score += 6; tokenMatched = true; }

        let synList = MENU_SYNONYMS[token] || [];
        if (!synList.length) {
            for (const [k, v] of Object.entries(MENU_SYNONYMS)) {
                if (fastLevenshtein(token, k) <= (token.length <= 4 ? 1 : 2)) {
                    synList = v;
                    score += 15;
                    break;
                }
            }
        }
        for (const s of synList) {
            if (name === s) { score += 60; tokenMatched = true; }
            else if (name.includes(s)) { score += 20; tokenMatched = true; }
            if (kw.includes(s)) { score += 20; tokenMatched = true; }
            if (cat.includes(s)) { score += 12; tokenMatched = true; }
            if (desc.includes(s)) { score += 4; tokenMatched = true; }
        }

        if (!tokenMatched) {
            const hayWords = (name + ' ' + cat + ' ' + desc + ' ' + kw).split(/[\s,()•+\\/-]+/).filter(Boolean);
            const maxDist = token.length <= 4 ? 1 : 2;
            const fuzzy = hayWords.some(w => fastLevenshtein(token, w) <= maxDist);
            if (fuzzy) { score += 12; tokenMatched = true; }
        }

        if (!tokenMatched) allTokensMatched = false;
    });

    return allTokensMatched ? score : 0;
};

window.smartMenuSearchEngine = function(dishes, query) {
    if (!query || !query.trim()) return dishes || [];
    const q = query.trim();
    const scored = (dishes || [])
        .map(d => ({ dish: d, score: window.scoreMenuDish(d, q) }))
        .filter(s => s.score > 0)
        .sort((a, b) => b.score - a.score)
        .map(s => s.dish);
    return scored;
};

window.filterAdminOrderDishes = function(query) {
    const q = (query || '').trim();
    const allDishes = window.cachedMenuItems || [];
    if (!q) {
        window.renderAdminOrderDishResults(allDishes.slice(0, 15));
        return;
    }
    const filtered = window.smartMenuSearchEngine(allDishes, q);
    window.renderAdminOrderDishResults(filtered);
};

window.renderAdminOrderDishResults = function(dishes) {
    const container = document.getElementById('admin-order-dish-results');
    if (!container) return;

    if (!dishes || dishes.length === 0) {
        container.innerHTML = `<div style="text-align:center; padding:12px; font-size:12px; color:#64748b;">No dishes found matching search</div>`;
        return;
    }

    container.innerHTML = dishes.map(d => {
        const dishId = d._id || d.id;
        const price = Number(d.price || 0);
        const isVeg = d.dietaryPreference === 'veg' || (!d.dietaryPreference && !d.diet && !d.isNonVeg);
        const icon = isVeg ? '🟢' : '🔴';
        const nameEscaped = (d.name || 'Dish').replace(/'/g, "\\'");
        const dishOptions = window.getAdminOrderDishOptions(d);
        const optionsEncoded = encodeURIComponent(JSON.stringify(dishOptions));
        
        return `
            <div style="display:flex; align-items:center; justify-content:space-between; padding:6px 10px; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.05); border-radius:8px; gap:8px; min-width:0; box-sizing:border-box;">
                <div style="display:flex; align-items:center; gap:8px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; flex:1; min-width:0;">
                    <span style="font-size:11px; flex-shrink:0;">${icon}</span>
                    <strong style="font-size:12.5px; color:#fff; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0; flex:1;">${d.name}</strong>
                    <span style="font-size:11.5px; color:#94a3b8; font-weight:600; flex-shrink:0;">₹${price}</span>
                </div>
                <button type="button" class="btn btn-sm" onclick="window.addAdminOrderItemWithOptions('${dishId}', '${nameEscaped}', ${price}, '${optionsEncoded}')"
                    style="padding:4px 12px; font-size:12px; font-weight:800; background:rgba(234,88,12,0.2); color:#ea580c; border:1px solid rgba(234,88,12,0.4); border-radius:6px; cursor:pointer; flex-shrink:0;">
                    ${dishOptions.length ? 'Choose' : '+ Add'}
                </button>
            </div>
        `;
    }).join('');
};

window.getAdminOrderDishOptions = function(dish) {
    const name = String(dish?.name || '').toLowerCase();
    const category = String(dish?.category || '').toLowerCase();
    const isThali = name.includes('thali') || category.includes('thali');
    const savedOptions = Array.isArray(dish?.options)
        ? dish.options.map(option => typeof option === 'string' ? { label: option, desc: '' } : option).filter(option => option?.label)
        : [];
    const pricedVariants = Array.isArray(dish?.variants)
        ? dish.variants.filter(variant => variant?.label && variant.isAvailable !== false).map(variant => {
            const matchingOption = savedOptions.find(option => option.label === variant.label);
            return {
                label: variant.label,
                desc: matchingOption?.desc || variant.description || '',
                price: Number(variant.price)
            };
        }).filter(option => Number.isFinite(option.price) && option.price >= 0)
        : [];
    if (pricedVariants.length) return pricedVariants;
    if (savedOptions.length) return savedOptions;
    if (isThali) {
        return [
            { label: 'Rice + Dal', desc: 'Steamed Basmati Rice with Homestyle Tadka Dal' },
            { label: '5 Roti (5 Pcs)', desc: '5 Fresh Hot Whole Wheat Tawa Rotis' },
            { label: 'Mix (Rice + Dal + 2 Rotis)', desc: 'Mini Rice, Homestyle Dal & 2 Hot Rotis' }
        ];
    }
    return Array.isArray(dish?.options) ? dish.options.map(option => typeof option === 'string' ? { label: option, desc: '' } : option).filter(option => option?.label) : [];
};

window.addAdminOrderItemWithOptions = function(id, name, price, encodedOptions) {
    let options = [];
    try {
        options = JSON.parse(decodeURIComponent(encodedOptions || '[]'));
    } catch (error) {
        console.warn('Could not read dish options:', error);
    }

    if (!Array.isArray(options) || options.length === 0) {
        window.addAdminOrderItem(id, name, price);
        return;
    }

    const titleEl = document.getElementById('admin-order-options-title');
    const subtitleEl = document.getElementById('admin-order-options-subtitle');
    const container = document.getElementById('admin-order-options-list');
    if (!container) return;

    if (titleEl) titleEl.textContent = name;
    if (subtitleEl) subtitleEl.textContent = String(name).toLowerCase().includes('thali') ? 'Choose your Thali combination' : 'Choose an option';
    container.innerHTML = options.map(option => `
        <button type="button" onclick="window.addAdminOrderItem('${id}', '${String(name).replace(/'/g, "\\'")}', ${Number.isFinite(Number(option.price)) ? Number(option.price) : Number(price)}, '${String(option.label).replace(/'/g, "\\'")}'); window.closeModal('admin-order-options-modal');" style="display:flex; justify-content:space-between; align-items:center; gap:12px; width:100%; padding:13px 14px; margin-bottom:8px; text-align:left; color:#fff; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.12); border-radius:10px; cursor:pointer;">
            <span><strong style="display:block; font-size:13px;">${option.label}</strong>${option.desc ? `<small style="display:block; color:#94a3b8; margin-top:3px;">${option.desc}</small>` : ''}</span>
            <span style="display:flex; align-items:center; gap:8px; flex-shrink:0;">${Number.isFinite(Number(option.price)) ? `<strong style="font-size:12px; color:#fdba74;">₹${Number(option.price)}</strong>` : ''}<i class="fas fa-chevron-right" style="color:#f97316;"></i></span>
        </button>
    `).join('');
    window.openModal('admin-order-options-modal');
};

window.addAdminOrderItem = function(id, name, price, selectedOption = '') {
    const cartId = selectedOption ? `${id}_${selectedOption.replace(/\s+/g, '-').toLowerCase()}` : id;
    const cartName = selectedOption ? `${name} (${selectedOption})` : name;
    const existing = adminOrderSelectedItems.find(item => item.id === cartId);
    if (existing) {
        existing.quantity += 1;
    } else {
        adminOrderSelectedItems.push({
            id: cartId,
            name: cartName,
            price: Number(price || 0),
            quantity: 1,
            selectedOption: selectedOption || null
        });
    }
    window.renderAdminOrderSelectedItems();
    window.recalcAdminOrderBill();
};

window.addAdminOrderCustomItem = function() {
    const nameInput = document.getElementById('admin-order-custom-name');
    const priceInput = document.getElementById('admin-order-custom-price');
    const name = String(nameInput?.value || '').trim();
    const priceValue = String(priceInput?.value || '').trim();
    const price = Number(priceValue);
    const showError = message => {
        if (typeof window.showAdminToast === 'function') {
            window.showAdminToast(message, 'error');
        } else {
            alert(message);
        }
    };

    if (!name) {
        showError('Please enter the custom dish name');
        nameInput?.focus();
        return;
    }

    if (!priceValue || !Number.isFinite(price) || price < 0) {
        showError('Please enter a valid non-negative dish price');
        priceInput?.focus();
        return;
    }

    adminOrderCustomItemSequence += 1;
    window.addAdminOrderItem(`custom-${Date.now()}-${adminOrderCustomItemSequence}`, name, price);
    nameInput.value = '';
    priceInput.value = '';
    nameInput.focus();
};

window.updateAdminOrderItemQty = function(index, delta) {
    if (!adminOrderSelectedItems[index]) return;
    adminOrderSelectedItems[index].quantity += delta;
    if (adminOrderSelectedItems[index].quantity <= 0) {
        adminOrderSelectedItems.splice(index, 1);
    }
    window.renderAdminOrderSelectedItems();
    window.recalcAdminOrderBill();
};

window.removeAdminOrderItem = function(index) {
    if (!adminOrderSelectedItems[index]) return;
    adminOrderSelectedItems.splice(index, 1);
    window.renderAdminOrderSelectedItems();
    window.recalcAdminOrderBill();
};

window.renderAdminOrderSelectedItems = function() {
    const container = document.getElementById('admin-order-selected-list');
    const countEl = document.getElementById('admin-order-items-count');
    if (!container) return;

    if (countEl) {
        const totalItemsCount = adminOrderSelectedItems.reduce((acc, it) => acc + it.quantity, 0);
        countEl.textContent = `${totalItemsCount} item${totalItemsCount === 1 ? '' : 's'}`;
    }

    if (adminOrderSelectedItems.length === 0) {
        container.innerHTML = `
            <div style="text-align:center; padding:20px; color:#64748b; font-size:12.5px;">
                No dishes selected yet. Search the menu or add a custom dish above.
            </div>
        `;
        return;
    }

    container.innerHTML = adminOrderSelectedItems.map((item, idx) => `
        <div style="display:flex; align-items:center; justify-content:space-between; padding:6px 8px; background:rgba(255,255,255,0.02); border-radius:8px; border:1px solid rgba(255,255,255,0.04); gap:8px; min-width:0; box-sizing:border-box;">
            <div style="flex:1; min-width:0; overflow:hidden;">
                <div style="font-size:12.5px; font-weight:700; color:#fff; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                    ${window.escapeAdminOrderHtml(item.name)}
                </div>
                <div style="font-size:11px; color:#94a3b8;">
                    ₹${item.price} each × ${item.quantity} = <strong style="color:#fbbf24;">₹${item.price * item.quantity}</strong>
                </div>
            </div>
            
            <div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
                <button type="button" onclick="window.updateAdminOrderItemQty(${idx}, -1)" 
                    style="width:24px; height:24px; border-radius:5px; background:rgba(255,255,255,0.08); border:1px solid rgba(255,255,255,0.12); color:#fff; font-weight:800; cursor:pointer; display:flex; align-items:center; justify-content:center;">
                    -
                </button>
                <span style="font-size:13px; font-weight:800; color:#fff; min-width:18px; text-align:center;">
                    ${item.quantity}
                </span>
                <button type="button" onclick="window.updateAdminOrderItemQty(${idx}, 1)" 
                    style="width:24px; height:24px; border-radius:5px; background:rgba(234,88,12,0.2); border:1px solid rgba(234,88,12,0.3); color:#ea580c; font-weight:800; cursor:pointer; display:flex; align-items:center; justify-content:center;">
                    +
                </button>
                <button type="button" onclick="window.removeAdminOrderItem(${idx})" title="Remove item" 
                    style="background:none; border:none; color:#ef4444; font-size:14px; cursor:pointer; padding:2px 4px; margin-left:4px;">
                    🗑️
                </button>
            </div>
        </div>
    `).join('');
};

window.recalcAdminOrderBill = function() {
    const subtotalEl = document.getElementById('admin-order-subtotal');
    const grandTotalEl = document.getElementById('admin-order-grand-total');
    const deliveryFeeInput = document.getElementById('admin-order-delivery-fee');
    const discountInput = document.getElementById('admin-order-discount');

    const subtotal = adminOrderSelectedItems.reduce((acc, it) => acc + (it.price * it.quantity), 0);
    const deliveryFee = currentAdminOrderType === 'delivery' ? Math.max(0, Number(deliveryFeeInput?.value || 0)) : 0;
    const discount = Math.max(0, Number(discountInput?.value || 0));
    const grandTotal = Math.max(0, subtotal + deliveryFee - discount);

    if (subtotalEl) subtotalEl.textContent = `₹${subtotal}`;
    if (grandTotalEl) grandTotalEl.textContent = `₹${grandTotal}`;

    // Render live Festive Free-Gift preview & next-tier nudge in Create Order modal
    const festiveBox = document.getElementById('admin-create-order-festive-box');
    if (festiveBox) {
        const cloudSetting = (Array.isArray(cachedStoreSettings) ? cachedStoreSettings.find(s => s.storeId === 'cloud') : null) || {};
        const offer = cloudSetting.festiveOffer;
        if (!offer || offer.isActive === false || !Array.isArray(offer.tiers) || offer.tiers.length === 0) {
            festiveBox.style.display = 'none';
            festiveBox.innerHTML = '';
        } else {
            const sortedTiers = [...offer.tiers].filter(t => Number(t.minAmount) > 0 && t.giftName).sort((a, b) => Number(a.minAmount) - Number(b.minAmount));
            let unlocked = null;
            let nextTier = null;
            for (const t of sortedTiers) {
                if (subtotal >= Number(t.minAmount)) unlocked = t;
                else { nextTier = t; break; }
            }
            festiveBox.style.display = 'block';
            const nextHint = nextTier
                ? `<div style="font-size:11.5px; color:#fbbf24; margin-top:4px;">💡 Add <strong>₹${Math.max(0, Math.ceil(Number(nextTier.minAmount) - subtotal))}</strong> more to unlock <strong>FREE ${nextTier.giftName}</strong></div>`
                : '';
            if (unlocked) {
                festiveBox.innerHTML = `
                    <div style="background:rgba(34,197,94,0.12); border:1px solid rgba(74,222,128,0.45); border-radius:10px; padding:10px 12px; display:flex; align-items:center; justify-content:space-between; gap:10px;">
                        <div style="display:flex; align-items:center; gap:9px;">
                            ${unlocked.image ? `<img src="${unlocked.image}" alt="" style="width:36px;height:36px;border-radius:8px;object-fit:cover;border:1px solid #4ade80;">` : `<span style="font-size:20px;">🎁</span>`}
                            <div>
                                <div style="font-size:12.5px; font-weight:800; color:#4ade80;">🎁 FREE ${unlocked.giftName} (Auto-Added)</div>
                                <div style="font-size:11px; color:#cbd5e1;">${offer.title || 'Festive Treats'} • Unlocked on ₹${unlocked.minAmount}+</div>
                                ${nextHint}
                            </div>
                        </div>
                        <span style="font-size:12px; font-weight:900; color:#4ade80;">FREE</span>
                    </div>
                `;
            } else if (nextTier) {
                festiveBox.innerHTML = `
                    <div style="background:rgba(249,115,22,0.1); border:1px dashed rgba(249,115,22,0.4); border-radius:10px; padding:8px 12px; font-size:12px; color:#fed7aa;">
                        🎁 <strong>${offer.title || 'Festive Treats'}:</strong> Add <strong>₹${Math.max(0, Math.ceil(Number(nextTier.minAmount) - subtotal))}</strong> more food value to auto-unlock <strong>FREE ${nextTier.giftName}</strong>!
                    </div>
                `;
            } else {
                festiveBox.style.display = 'none';
                festiveBox.innerHTML = '';
            }
        }
    }
};

window.showAdminOrderCreatedShareModal = function(resData, orderMeta) {
    let modal = document.getElementById('admin-order-created-share-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'admin-order-created-share-modal';
        modal.className = 'modal hidden';
        modal.style.zIndex = '99999';
        modal.innerHTML = `
            <div class="modal-content" style="max-width:460px; padding:22px; background:#141720; border:1.5px solid rgba(34,197,94,0.45); border-radius:16px; color:#fff;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
                    <h3 style="margin:0; font-size:1.1rem; font-weight:800; color:#4ade80;" id="aocs-title">✅ Order Created!</h3>
                    <button type="button" class="modal-close-btn" onclick="window.closeModal('admin-order-created-share-modal')">✕</button>
                </div>
                <div id="aocs-body" style="font-size:13px; color:#cbd5e1; line-height:1.5; margin-bottom:16px;"></div>
                <div style="display:flex; flex-direction:column; gap:10px;">
                    <button type="button" id="aocs-wa-btn" class="btn btn-primary" style="width:100%; background:#16a34a; border:none; font-weight:800; padding:12px;">
                        📲 Send Order Details on WhatsApp
                    </button>
                    <button type="button" id="aocs-copy-btn" class="btn btn-secondary" style="width:100%; border:1px solid rgba(37,211,102,0.35); color:#86efac; font-weight:700;">
                        📋 Copy Message (Emoji-Safe)
                    </button>
                    <button type="button" class="btn btn-secondary" style="width:100%;" onclick="window.closeModal('admin-order-created-share-modal')">
                        Done / Close
                    </button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
    }

    const orderId = resData.orderId || resData._id || resData.id || 'LW-New';
    const shortId = String(orderId).slice(-6).toUpperCase();
    const isNewCust = Boolean(resData.isNewCustomer);
    const pin = String(resData.tempPassword || '').trim();
    const cleanPhone = String(orderMeta.phone || '').replace(/\D/g, '').slice(-10);
    const isTakeaway = orderMeta.orderType === 'takeaway';
    const finalItems = Array.isArray(resData.items) && resData.items.length ? resData.items : orderMeta.items;
    const freeGifts = finalItems.filter(it => it && (it.isFree || it.isFreeGift || Number(it.price) === 0));

    const baseUrl = typeof window.getFrontendBaseUrl === 'function' ? window.getFrontendBaseUrl() : 'https://littiwale.co.in';
    const trackingLink = `${baseUrl}/track.html?id=${encodeURIComponent(orderId)}`;
    const loginLink = `${baseUrl}/login.html`;

    const titleEl = document.getElementById('aocs-title');
    if (titleEl) titleEl.textContent = `✅ Order #${shortId} Created!`;

    const bodyEl = document.getElementById('aocs-body');
    if (bodyEl) {
        bodyEl.innerHTML = `
            <div style="background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.08); border-radius:10px; padding:10px 12px; margin-bottom:10px;">
                <div><strong>Customer:</strong> ${window.escapeAdminOrderHtml(orderMeta.name)} (+91 ${cleanPhone})</div>
                <div><strong>Mode:</strong> ${isTakeaway ? '🛍️ Self Pickup (Cloud Kitchen)' : '🚚 Home Delivery'} • <strong>Total:</strong> ₹${orderMeta.grandTotal}</div>
                ${freeGifts.length > 0 ? `<div style="margin-top:6px; color:#4ade80; font-weight:800;">🎁 Free Gift Added: ${freeGifts.map(g => window.escapeAdminOrderHtml(g.name)).join(', ')}</div>` : ''}
            </div>
            ${isNewCust && pin ? `
                <div style="background:rgba(249,115,22,0.12); border:1px solid rgba(249,115,22,0.4); border-radius:10px; padding:10px 12px;">
                    <div style="font-size:11.5px; font-weight:800; color:#fb923c; text-transform:uppercase; margin-bottom:4px;">🔐 New Customer Account Created</div>
                    <div>Website Login Mobile: <strong>+91 ${cleanPhone}</strong></div>
                    <div style="display:flex; align-items:center; justify-content:space-between; margin-top:4px;">
                        <span>4-Char Login PIN: <strong style="font-size:16px; color:#fff; letter-spacing:2px;">${window.escapeAdminOrderHtml(pin)}</strong></span>
                        <button type="button" onclick="navigator.clipboard?.writeText('${pin}'); window.showAdminToast('PIN copied: ${pin}', 'success');" style="background:rgba(255,255,255,0.1); border:1px solid rgba(255,255,255,0.2); color:#fff; border-radius:6px; padding:4px 8px; font-size:11px; cursor:pointer;">Copy PIN</button>
                    </div>
                </div>
            ` : ''}
        `;
    }

    const buildCreatedShareMsg = () => {
        const waItems = finalItems.map(it => window.formatAdminWaOrderItem(it)).join('\n');
        const locText = isTakeaway
            ? `*📍 Pickup Location:* ${window.CLOUD_KITCHEN_PICKUP_ADDRESS}\n*🗺️ Google Maps Directions:* ${window.CLOUD_KITCHEN_MAP_URL}`
            : `*📍 Delivery Address:* ${orderMeta.fullAddress}`;
        const pinBlock = (isNewCust && pin)
            ? `\n\n🔐 *YOUR LITTIWALE ACCOUNT IS READY!*\n• Website: ${baseUrl}\n• Login Mobile: ${cleanPhone}\n• Login PIN: *${pin}*\n• Login Link: ${loginLink}\n👉 Agli baar aap seedha website par apne mobile number aur is PIN se login karke fast direct order & live track kar sakte hain!`
            : `\n\n👉 Agli baar aap seedha *${baseUrl}* par apna mobile number daalkar directly order & track kar sakte hain!`;
        const bill = window.formatAdminWaBillBreakdown({
            ...(resData && typeof resData === 'object' ? resData : {}),
            orderType: orderMeta.orderType,
            paymentMethod: orderMeta.paymentMethod,
            subtotal: orderMeta.subtotal ?? resData?.subtotal ?? orderMeta.grandTotal,
            deliveryCharge: orderMeta.deliveryCharge ?? resData?.deliveryCharge ?? 0,
            discount: orderMeta.discount ?? resData?.discount ?? 0,
            finalTotal: orderMeta.grandTotal
        });

        return `*✅ ORDER CONFIRMED — LITTIWALE BARBIL*\n\n` +
            `Hi *${orderMeta.name}*,\n` +
            `Your order *#${shortId}* is confirmed! 👨‍🍳🔥\n\n` +
            `${locText}\n\n` +
            `*📋 Order Items:*\n${waItems}\n\n` +
            `${bill.text}\n` +
            `*🔴 Live Track Order:* ${trackingLink}` +
            pinBlock +
            `\n\n*— Team Littiwale Barbil*`;
    };

    const waBtn = document.getElementById('aocs-wa-btn');
    if (waBtn) {
        waBtn.textContent = (isNewCust && pin) ? '📲 Send Order + Login PIN on WhatsApp' : '📲 Send Order Details on WhatsApp';
        waBtn.onclick = () => {
            window.openWhatsAppMessage(`91${cleanPhone}`, buildCreatedShareMsg());
        };
    }

    const aocsCopyBtn = document.getElementById('aocs-copy-btn');
    if (aocsCopyBtn) {
        aocsCopyBtn.onclick = () => window.copyWhatsAppMessageText(buildCreatedShareMsg(), 'Order confirmation message');
    }

    if (typeof window.openModal === 'function') {
        window.openModal('admin-order-created-share-modal');
    } else {
        modal.classList.remove('hidden');
    }
};

window.submitAdminOrder = async function() {
    const phoneInput = document.getElementById('create-order-phone');
    const nameInput = document.getElementById('create-order-name');
    const emailInput = document.getElementById('create-order-email');
    const addressInput = document.getElementById('create-order-address');
    const landmarkInput = document.getElementById('create-order-landmark');
    const notesInput = document.getElementById('create-order-notes');
    const deliveryFeeInput = document.getElementById('admin-order-delivery-fee');
    const discountInput = document.getElementById('admin-order-discount');
    const submitBtn = document.getElementById('admin-create-order-submit-btn');

    const phone = String(phoneInput?.value || '').replace(/\D/g, '').slice(-10);
    const name = (nameInput?.value || '').trim();
    const email = (emailInput?.value || '').trim();
    const address = (addressInput?.value || '').trim();
    const landmark = (landmarkInput?.value || '').trim();
    const notes = (notesInput?.value || '').trim();

    // Validations
    if (phone.length !== 10) {
        if (typeof window.showAdminToast === 'function') {
            window.showAdminToast('Please enter a valid 10-digit mobile number', 'error');
        } else {
            alert('Please enter a valid 10-digit mobile number');
        }
        phoneInput?.focus();
        return;
    }

    if (!name) {
        if (typeof window.showAdminToast === 'function') {
            window.showAdminToast('Please enter customer name', 'error');
        } else {
            alert('Please enter customer name');
        }
        nameInput?.focus();
        return;
    }

    if (currentAdminOrderType === 'delivery' && !address) {
        if (typeof window.showAdminToast === 'function') {
            window.showAdminToast('Please enter delivery address for Home Delivery', 'error');
        } else {
            alert('Please enter delivery address for Home Delivery');
        }
        addressInput?.focus();
        return;
    }

    if (adminOrderSelectedItems.length === 0) {
        if (typeof window.showAdminToast === 'function') {
            window.showAdminToast('Please add at least one dish to the order', 'error');
        } else {
            alert('Please add at least one dish to the order');
        }
        return;
    }

    const subtotal = adminOrderSelectedItems.reduce((acc, it) => acc + (it.price * it.quantity), 0);
    const deliveryCharge = currentAdminOrderType === 'delivery' ? Math.max(0, Number(deliveryFeeInput?.value || 0)) : 0;
    const discount = Math.max(0, Number(discountInput?.value || 0));
    const grandTotal = Math.max(0, subtotal + deliveryCharge - discount);

    const fullAddress = currentAdminOrderType === 'delivery' 
        ? (landmark ? `${address}, Near: ${landmark}` : address) 
        : 'Takeaway / Store Pickup';

    const orderPayload = {
        customerName: name,
        customerPhone: phone,
        customerEmail: email,
        customerAddress: fullAddress,
        items: adminOrderSelectedItems.map(it => ({
            id: it.id,
            name: it.name,
            price: it.price,
            quantity: it.quantity,
            ...(it.selectedOption ? { selectedOption: it.selectedOption } : {})
        })),
        subtotal: subtotal,
        deliveryCharge: deliveryCharge,
        discount: discount,
        total: grandTotal,
        finalTotal: grandTotal,
        orderType: currentAdminOrderType,
        paymentMethod: currentAdminOrderPayment, // Strictly 'COD' or 'Online'
        notes: notes,
        status: 'accepted'
    };

    // UI Loading state
    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = '⏳ Creating Order...';
    }

    try {
        const authPin = sessionStorage.getItem('adminPin') || localStorage.getItem('adminPin') || '1234';
        const res = await fetch(`${API_URL}/orders`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-admin-pin': authPin,
                'x-pin': authPin
            },
            body: JSON.stringify(orderPayload)
        });

        const data = await res.json();

        if (res.ok && data.success) {
            const placedId = data.orderId || data._id || data.id || 'LW-New';
            if (typeof window.showAdminToast === 'function') {
                window.showAdminToast(`✅ Order ${placedId} created successfully! Synced to customer profile.`, 'success');
            } else {
                alert(`Order ${placedId} created successfully!`);
            }

            // Close modal
            window.closeModal('modal-create-order');

            // Show instant WhatsApp Share + New Customer PIN + Free Gift summary modal
            if (typeof window.showAdminOrderCreatedShareModal === 'function') {
                window.showAdminOrderCreatedShareModal(data, {
                    name,
                    phone,
                    fullAddress,
                    orderType: currentAdminOrderType,
                    paymentMethod: currentAdminOrderPayment,
                    subtotal,
                    deliveryCharge,
                    discount,
                    grandTotal,
                    items: orderPayload.items
                });
            }

            // Refresh orders view
            if (typeof window.fetchAndRenderOrders === 'function') {
                window.fetchAndRenderOrders();
            } else if (typeof refreshOrders === 'function') {
                refreshOrders();
            }

            // Fix: Also refresh staff kitchen queue & KPIs so new order appears immediately in print/kitchen section
            if (typeof window.updateStaffOperationalKPIs === 'function') {
                window.updateStaffOperationalKPIs();
            }
            if (typeof window.renderStaffLiveQueue === 'function') {
                window.renderStaffLiveQueue();
            }
        } else {
            const err = data.error || 'Failed to create order';
            if (typeof window.showAdminToast === 'function') {
                window.showAdminToast(`Error: ${err}`, 'error');
            } else {
                alert(`Error: ${err}`);
            }
        }
    } catch(err) {
        console.error('Order creation error:', err);
        if (typeof window.showAdminToast === 'function') {
            window.showAdminToast('Server error while creating order', 'error');
        } else {
            alert('Server error while creating order');
        }
    } finally {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = '⚡ Confirm & Place Order';
        }
    }
};

// ==========================================================================
// ROLE-BASED ACCESS CONTROL (RBAC) CONTROLLER
// ==========================================================================
window.applyRoleBasedUI = function() {
    let user = {};
    try {
        user = JSON.parse(localStorage.getItem('adminUser') || sessionStorage.getItem('adminUser') || '{}');
    } catch(e) {}
    
    const role = user.role || 'superadmin';
    const isOrderManager = (role === 'order_manager' || (user.email && user.email.toLowerCase().includes('orders@')));

    const staffHub = document.getElementById('staff-dashboard-hub');
    const superadminView = document.getElementById('superadmin-dashboard-view');
    const superadminBanner = document.getElementById('superadmin-welcome-banner');
    const navContentGroup = document.getElementById('nav-group-content');
    const navInsightsLabel = document.getElementById('nav-label-insights');
    const profileRoleBadge = document.querySelector('.header-profile-role');
    const profileMenu = document.querySelector('.header-profile-menu');

    // Sidebar selectors restricted for Order Manager
    const restrictedNavSelectors = [
        'button[data-target="finance-section"]',
        'button[data-target="analytics-section"]',
        'button[data-target="seo-section"]',
        'button[data-target="settings-section"]',
        'button[data-target="coupons-section"]',
        'button[data-target="media-library-section"]'
    ];

    if (isOrderManager) {
        if (staffHub) staffHub.style.display = 'none';
        if (superadminView) superadminView.style.display = 'block';
        if (superadminBanner) superadminBanner.style.display = 'block';
        if (navContentGroup) navContentGroup.style.display = 'none';
        if (navInsightsLabel) navInsightsLabel.style.display = 'none';
        if (profileRoleBadge) profileRoleBadge.textContent = 'Orders & Kitchen Desk';
        if (profileMenu) {
            profileMenu.onclick = null;
            profileMenu.style.cursor = 'default';
            profileMenu.title = 'Orders & Kitchen Desk';
        }

        restrictedNavSelectors.forEach(selector => {
            document.querySelectorAll(selector).forEach(el => {
                el.style.display = 'none';
            });
        });

        // Update staff operational KPIs and render live queue
        window.updateStaffOperationalKPIs();
    } else {
        if (staffHub) staffHub.style.display = 'none';
        if (superadminView) superadminView.style.display = 'block';
        if (superadminBanner) superadminBanner.style.display = 'block';
        if (navContentGroup) navContentGroup.style.display = 'block';
        if (navInsightsLabel) navInsightsLabel.style.display = 'block';
        if (profileRoleBadge) profileRoleBadge.textContent = 'Master SuperAdmin';
        if (profileMenu) {
            profileMenu.onclick = () => window.switchSection('settings-section');
            profileMenu.style.cursor = 'pointer';
            profileMenu.title = 'Admin Settings';
        }

        restrictedNavSelectors.forEach(selector => {
            document.querySelectorAll(selector).forEach(el => {
                el.style.display = 'flex';
            });
        });

        window.updateStaffOperationalKPIs();
    }
};

window.getAdminOrderPaymentBadge = function(ord) {
    const payment = String(ord?.paymentMethod || 'COD').toUpperCase();
    const details = typeof window.getStoredOrderPaymentDetails === 'function'
        ? window.getStoredOrderPaymentDetails(ord)
        : {
            total: Math.max(0, Number(ord?.finalTotal || ord?.total || 0)),
            paid: Math.max(0, Number(ord?.amountPaid || 0)),
            due: Math.max(0, Number(ord?.finalTotal || ord?.total || 0) - Number(ord?.amountPaid || 0)),
            status: String(ord?.paymentStatus || 'pending').toLowerCase()
        };

    if (payment === 'COD') {
        if (details.status === 'paid') {
            return { label: '💵 COD (Paid)', receiptTag: '💵 COD PAID', receiptLine: 'Cash on Delivery (Paid)', color: '#4ade80' };
        }
        return { label: '💵 COD', receiptTag: '💵 COD', receiptLine: 'Cash on Delivery (COD)', color: '#fbbf24' };
    }

    if (details.status === 'paid') {
        return { label: '💳 Paid Online', receiptTag: '💳 PAID', receiptLine: 'Paid Online (Verified)', color: '#4ade80' };
    }
    if (details.status === 'partial') {
        return {
            label: `💳 Partial (₹${details.paid})`,
            receiptTag: '💳 PARTIAL',
            receiptLine: `UPI Partial (₹${details.paid} paid, ₹${details.due} due)`,
            color: '#fbbf24'
        };
    }
    return {
        label: '⏳ UPI (Verify Payment)',
        receiptTag: '⏳ UPI PENDING',
        receiptLine: 'UPI (Payment Verification Pending)',
        color: '#fb923c'
    };
};

window.renderStaffLiveQueue = function() {
    const container = document.getElementById('staff-live-orders-container');
    if (!container) return;

    const orders = window.cachedOrders || [];
    const activeOrders = orders.filter(o => {
        const s = String(o.status || '').toLowerCase();
        return s === 'pending' || s === 'new' || s === 'confirmed' || s === 'cooking' || s === 'preparing' || s === 'dispatched';
    });
    
    const displayOrders = activeOrders.length > 0 ? activeOrders : orders.slice(0, 8);

    if (displayOrders.length === 0) {
        container.innerHTML = `
            <div style="text-align:center; padding:32px 16px; background:#12131b; border-radius:12px; border:1px dashed rgba(255,255,255,0.1);">
                <div style="font-size:32px; margin-bottom:8px;">🍳</div>
                <div style="font-size:14px; font-weight:800; color:#fff;">No Live Orders in Kitchen</div>
                <div style="font-size:12px; color:#94a3b8; margin-top:4px;">Incoming customer orders will alert and appear here automatically.</div>
            </div>
        `;
        return;
    }

    container.innerHTML = displayOrders.map(ord => {
        const shortId = (ord.orderId || ord._id || 'LW-ORD').toString().slice(-6).toUpperCase();
        const status = String(ord.status || 'pending').toLowerCase();
        const isTakeaway = String(ord.orderType || '').toLowerCase() === 'takeaway';
        const grandTotal = Number(ord.finalTotal || ord.total || 0);
        const paymentBadge = window.getAdminOrderPaymentBadge(ord);
        const items = Array.isArray(ord.items) ? ord.items : [];
        const itemsSummary = items.map(it => `
            <span style="display:inline-flex; align-items:center; background:rgba(255,255,255,0.06); padding:3px 8px; border-radius:6px; font-size:12px; color:#f1f5f9; border:1px solid rgba(255,255,255,0.08);">
                <strong style="color:#fb923c; margin-right:4px;">${it.quantity || 1}x</strong> ${window.escapeAdminOrderHtml(it.name)}
            </span>
        `).join(' ');

        let statusBadge = `<span style="background:rgba(245,158,11,0.2); color:#fbbf24; border:1px solid rgba(245,158,11,0.4); padding:3px 10px; border-radius:12px; font-size:11.5px; font-weight:800;">Pending</span>`;
        if (status === 'confirmed' || status === 'cooking' || status === 'preparing') {
            statusBadge = `<span style="background:rgba(59,130,246,0.2); color:#60a5fa; border:1px solid rgba(59,130,246,0.4); padding:3px 10px; border-radius:12px; font-size:11.5px; font-weight:800;">👨‍🍳 Cooking</span>`;
        } else if (status === 'dispatched') {
            statusBadge = `<span style="background:rgba(168,85,247,0.2); color:#c084fc; border:1px solid rgba(168,85,247,0.4); padding:3px 10px; border-radius:12px; font-size:11.5px; font-weight:800;">🛵 Out for Delivery</span>`;
        } else if (status === 'delivered') {
            statusBadge = `<span style="background:rgba(34,197,94,0.2); color:#4ade80; border:1px solid rgba(34,197,94,0.4); padding:3px 10px; border-radius:12px; font-size:11.5px; font-weight:800;">✅ Delivered</span>`;
        }

        const dateStr = ord.createdAt 
            ? new Date(ord.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            : 'Just now';

        return `
            <div style="background:#151621; border:1.5px solid rgba(255,255,255,0.08); border-radius:14px; padding:16px; display:flex; flex-direction:column; gap:12px; transition:border-color 0.2s;">
                <!-- Header: ID, Type, Time, Status -->
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                    <div style="display:flex; align-items:center; gap:8px;">
                        <span style="font-family:monospace; font-size:13.5px; font-weight:900; color:#fff; background:rgba(255,255,255,0.08); padding:3px 8px; border-radius:6px;">
                            #${shortId}
                        </span>
                        <span style="font-size:12px; font-weight:700; color:${isTakeaway ? '#38bdf8' : '#a78bfa'};">
                            ${isTakeaway ? '🥡 Takeaway' : '🛵 Delivery'}
                        </span>
                        <span style="font-size:11.5px; color:#94a3b8;">${dateStr}</span>
                    </div>
                    <div>
                        ${statusBadge}
                    </div>
                </div>

                <!-- Customer Details -->
                <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:8px; font-size:13px;">
                    <div>
                        <strong style="color:#fff;">${ord.customerName || 'Walk-in / Customer'}</strong>
                        <span style="color:#94a3b8; margin-left:6px;">
                            📞 <a href="tel:${ord.customerPhone}" style="color:#38bdf8; text-decoration:none; font-weight:700;">${ord.customerPhone || 'N/A'}</a>
                        </span>
                        ${!isTakeaway && ord.customerAddress ? `<div style="font-size:12px; color:#cbd5e1; margin-top:2px;">📍 ${ord.customerAddress}</div>` : ''}
                        ${ord.notes || ord.deliveryNotes ? `<div style="font-size:11.5px; color:#fbbf24; font-style:italic; margin-top:2px;">📝 Note: ${ord.notes || ord.deliveryNotes}</div>` : ''}
                    </div>
                    <div style="text-align:right;">
                        <div style="font-size:15px; font-weight:900; color:#fff;">₹${grandTotal}</div>
                        <span style="font-size:11px; font-weight:700; color:${paymentBadge.color};">
                            ${paymentBadge.label}
                        </span>
                    </div>
                </div>

                <!-- Ordered Items -->
                <div style="display:flex; flex-wrap:wrap; gap:6px; background:#0d0e14; padding:8px 10px; border-radius:8px;">
                    ${itemsSummary}
                </div>

                <!-- Actions Bar: 🖨️ Thermal Bill + Manage Actions -->
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding-top:4px; border-top:1px solid rgba(255,255,255,0.06); flex-wrap:wrap;">
                    <button type="button" class="btn btn-sm" onclick="window.printThermalReceipt('${ord._id || ord.id}')"
                        style="background:linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%); color:#fff; font-weight:800; font-size:12px; padding:6px 14px; border-radius:8px; border:none; cursor:pointer; display:inline-flex; align-items:center; gap:6px;">
                        <span>🖨️ Thermal Bill</span>
                    </button>
                    
                    <div style="display:flex; gap:6px;">
                        <button type="button" class="btn btn-sm btn-secondary" onclick="openOrderQuickModal('${ord._id || ord.id}')"
                            style="font-size:12px; padding:6px 12px; font-weight:700;">
                            ⚡ Update Status / Details
                        </button>
                    </div>
                </div>
            </div>
        `;
    }).join('');
};

window.updateStaffOperationalKPIs = function() {
    const orders = window.cachedOrders || [];
    const menu = window.cachedMenuItems || [];

    // Fix: Use IST midnight as the start of "today" (IST = UTC+5:30)
    const nowIST = new Date(Date.now() + (5.5 * 60 * 60 * 1000));
    const istMidnight = new Date(nowIST);
    istMidnight.setUTCHours(0, 0, 0, 0); // midnight in IST = 18:30 UTC previous day
    const todayOrders = orders.filter(o => o.createdAt && new Date(o.createdAt) >= istMidnight);

    const pendingOrders = orders.filter(o => {
        const st = String(o.status || 'pending').toLowerCase();
        return st === 'pending' || st === 'new';
    });
    const deliveredToday = todayOrders.filter(o => String(o.status || '').toLowerCase() === 'delivered');
    const outOfStockDishes = menu.filter(m => m.isAvailable === false);

    const elToday = document.getElementById('staff-kpi-today-orders');
    const elPending = document.getElementById('staff-kpi-pending-orders');
    const elPendingText = document.getElementById('staff-pending-count-text');
    const elDelivered = document.getElementById('staff-kpi-delivered-orders');
    const elOutStock = document.getElementById('staff-kpi-out-stock');

    // Fix: Removed `|| orders.length` fallback — show 0 if no orders today, not total all-time orders
    if (elToday) elToday.textContent = todayOrders.length;
    if (elPending) elPending.textContent = pendingOrders.length;
    if (elPendingText) elPendingText.textContent = `${pendingOrders.length} Pending Orders`;
    if (elDelivered) elDelivered.textContent = deliveredToday.length;
    if (elOutStock) elOutStock.textContent = outOfStockDishes.length;

    // Also update the live kitchen queue
    window.renderStaffLiveQueue();
};

// ==========================================================================
// 1-CLICK THERMAL RECEIPT BUILDER & PRINTER (ESC/POS 58mm / 80mm BLUETOOTH)
// ==========================================================================
window.currentSelectedStationOrderId = null;

window.buildThermalReceiptHTML = function(order, isPrintIframe = false) {
    if (!order) return '<div style="text-align:center; padding:30px; color:#000000; font-weight:800;">No order data</div>';

    const shortId = (order.orderId || order._id || 'LW-ORD').toString().slice(-6).toUpperCase();
    const formattedDate = order.createdAt 
        ? new Date(order.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'short' })
        : new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'short' });
    
    const isTakeaway = (order.orderType === 'takeaway' || order.orderType === 'pickup' || (order.customerAddress && /takeaway|self-pickup|pickup/i.test(order.customerAddress)));
    const cleanPhone = String(order.customerPhone || '').replace(/\D/g, '').slice(-10);
    const items = Array.isArray(order.items) ? order.items : [];
    const subtotal = Number(order.subtotal || order.total || 0);
    const deliveryCharge = isTakeaway ? 0 : Number(order.deliveryCharge || 0);
    const discount = Number(order.discount || 0);
    const grandTotal = Number(order.finalTotal || order.total || 0);
    const paymentBadge = window.getAdminOrderPaymentBadge(order);

    const itemsHtml = items.map(it => `
        <div style="display:flex; justify-content:space-between; align-items:flex-start; font-size:12px; color:#000000 !important; font-weight:800; margin-bottom:6px;">
            <div style="display:flex; align-items:flex-start; gap:6px; max-width:76%;">
                <span style="font-weight:900; color:#000000 !important; border:1px solid #000000; padding:1px 5px; border-radius:4px; font-size:10.5px; background:#fff; flex-shrink:0;">${it.quantity || 1}x</span>
                <span style="font-weight:800; line-height:1.3; color:#000000 !important; word-break:break-word;">${window.escapeAdminOrderHtml(window.formatAdminOrderItemDisplay(it))}</span>
            </div>
            <span style="font-weight:900; color:#000000 !important; font-size:12.5px; flex-shrink:0; margin-left:6px;">₹${it.subtotal || ((Number(it.price || 0)) * (Number(it.quantity || 1)))}</span>
        </div>
    `).join('') || '<div style="color:#000000; font-size:12px; text-align:center; font-weight:700;">Items list unavailable</div>';

    const innerTicket = `
        <!-- Header with Logo (Identical to Customer Tracking Slip) -->
        <div style="text-align:center; color:#000000 !important;">
            <div style="display:flex; align-items:center; justify-content:center; gap:10px; margin-bottom:6px;">
                <img src="images/logo.png" onerror="this.src='/images/logo.png'" alt="Littiwale" style="width:38px; height:38px; object-fit:contain; border-radius:8px;">
                <div style="text-align:left;">
                    <div style="font-size:19px; font-weight:900; color:#000000 !important; letter-spacing:-0.5px; line-height:1.1;">LITTIWALE</div>
                    <div style="font-size:10px; font-weight:900; color:#000000 !important; letter-spacing:0.8px; text-transform:uppercase;">Taste of Desi Swag</div>
                </div>
            </div>
            <div style="font-size:10.5px; color:#000000 !important; line-height:1.4; margin-top:3px; font-weight:800;">
                Ward No. 7, Punjabi Para, Barbil, Odisha - 758035<br>
                Ph / WhatsApp: +91 63706 80744<br>
                Instagram: @littiwaleofficial | Website: www.littiwale.co.in
            </div>
            
            <div style="height:1px; border-bottom:1.5px dashed #000000; margin:9px 0;"></div>
            
            <div style="display:flex; justify-content:space-between; align-items:center; font-size:12px; font-weight:900; color:#000000 !important;">
                <span>ORDER: <strong>#${shortId}</strong></span>
                <span>${formattedDate}</span>
            </div>
            <div style="display:flex; justify-content:space-between; align-items:center; font-size:11px; font-weight:900; color:#000000 !important; margin-top:3px;">
                <span>TYPE: ${isTakeaway ? 'TAKEAWAY (SELF PICKUP)' : 'HOME DELIVERY / KOT'}</span>
                <span>${paymentBadge.receiptTag}</span>
            </div>

            <div style="height:1px; border-bottom:1.5px dashed #000000; margin:9px 0;"></div>
        </div>

        <!-- Ordered Items (Matching Tracking Page Style) -->
        <div style="display:flex; flex-direction:column; margin-bottom:6px;">
            ${itemsHtml}
        </div>

        <div style="height:1px; border-bottom:1.5px dashed #000000; margin:8px 0;"></div>

        <!-- Billing Breakdown -->
        <div style="display:flex; flex-direction:column; gap:4px; font-size:11.5px; color:#000000 !important; font-weight:700;">
            <div style="display:flex; justify-content:space-between; align-items:center;">
                <span>Food Subtotal</span>
                <span style="font-weight:900; color:#000000 !important;">₹${subtotal}</span>
            </div>
            ${discount > 0 ? `
            <div style="display:flex; justify-content:space-between; align-items:center; font-weight:800;">
                <span>Coupon Discount</span>
                <span style="font-weight:900; color:#000000 !important;">-₹${discount}</span>
            </div>` : ''}
            <div style="display:flex; justify-content:space-between; align-items:center;">
                <span>Delivery Fee</span>
                <span style="font-weight:900; color:#000000 !important;">${isTakeaway ? 'FREE' : (deliveryCharge > 0 ? `₹${deliveryCharge}` : 'FREE')}</span>
            </div>
        </div>

        <div style="height:3px; border-top:1.5px dashed #000000; border-bottom:1.5px dashed #000000; margin:8px 0;"></div>

        <div style="display:flex; justify-content:space-between; align-items:center; font-size:15px; font-weight:900; color:#000000 !important; padding:2px 0;">
            <span>TOTAL PAYABLE</span>
            <span style="font-size:16px; font-weight:900; color:#000000 !important;">₹${grandTotal}</span>
        </div>

        <div style="height:3px; border-top:1.5px dashed #000000; border-bottom:1.5px dashed #000000; margin:8px 0;"></div>

        <!-- Customer Delivery Info -->
        <div style="font-size:11px; color:#000000 !important; line-height:1.45; background:#f4f4f5; padding:8px 10px; border-radius:6px; border:1px solid #000000; font-weight:800; margin:8px 0;">
            <div><strong>Deliver To:</strong> ${order.customerName || 'Customer'} (${cleanPhone ? '+91 ' + cleanPhone : 'N/A'})</div>
            ${!isTakeaway && order.customerAddress ? `<div><strong>Address:</strong> ${order.customerAddress}</div>` : (isTakeaway ? '<div><strong>Mode:</strong> Counter Self Pickup</div>' : '')}
            <div><strong>Payment:</strong> ${paymentBadge.receiptLine}</div>
            ${order.deliveryNotes || order.notes ? `<div style="margin-top:2px;"><strong>Note:</strong> ${order.deliveryNotes || order.notes}</div>` : ''}
        </div>

        <!-- Barcode & Tracking Footer -->
        <div style="text-align:center; margin-top:8px; padding-top:6px; border-top:1.5px dashed #000000; color:#000000 !important;">
            <div style="height:22px; margin:0 auto 3px; max-width:180px; background:repeating-linear-gradient(90deg, #000 0px, #000 2px, transparent 2px, transparent 4px, #000 4px, #000 7px, transparent 7px, transparent 9px, #000 9px, #000 10px, transparent 10px, transparent 13px, #000 13px, #000 16px, transparent 16px, transparent 17px);"></div>
            <div style="font-size:10px; font-weight:900; letter-spacing:2px; color:#000000 !important;">* ${shortId} *</div>
            <div style="font-size:9.5px; font-weight:800; line-height:1.45; margin-top:5px; color:#000000 !important;">
                *** THANK YOU FOR ORDERING • LITTIWALE ***<br>
                Instagram: <strong>@littiwaleofficial</strong> • <strong>www.littiwale.co.in</strong><br>
                Party & Bulk Orders: <strong>+91 6370680744</strong>
            </div>
        </div>
    `;

    if (isPrintIframe) {
        return `
            <!DOCTYPE html>
            <html>
            <head>
                <meta charset="utf-8">
                <title>Thermal Receipt - #${shortId}</title>
                <style>
                    @page {
                        size: 80mm auto;
                        margin: 0;
                    }
                    * {
                        box-sizing: border-box;
                        color: #000000 !important;
                        -webkit-print-color-adjust: exact !important;
                        print-color-adjust: exact !important;
                    }
                    body {
                        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
                        margin: 0;
                        padding: 6px 10px;
                        width: 74mm;
                        color: #000000 !important;
                        background: #ffffff !important;
                        font-size: 12px;
                        font-weight: 800;
                        line-height: 1.35;
                    }
                </style>
            </head>
            <body>
                ${innerTicket}
            </body>
            </html>
        `;
    }

    return `
        <div style="font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; font-size:11.5px; line-height:1.35; color:#000000 !important; background:#ffffff; padding:10px 8px; max-width:320px; margin:0 auto; font-weight:700;">
            ${innerTicket}
        </div>
    `;
};

window.printThermalReceipt = async function(orderId) {
    let order = (window.cachedOrders || []).find(o => String(o._id) === String(orderId) || String(o.orderId) === String(orderId));
    if (!order) {
        try {
            const authPin = sessionStorage.getItem('adminPin') || localStorage.getItem('adminPin') || '1234';
            const res = await fetch(`${API_URL}/orders/${orderId}`, {
                headers: { 'x-admin-pin': authPin, 'x-pin': authPin }
            });
            const data = await res.json();
            order = data.order || data;
        } catch(e) {
            console.error('Failed to load order for thermal print:', e);
        }
    }
    if (!order) {
        if (typeof window.showAdminToast === 'function') {
            window.showAdminToast('Could not load order for printing', 'error');
        } else {
            alert('Could not load order for printing');
        }
        return;
    }

    const shortId = (order.orderId || order._id || 'LW-ORD').toString().slice(-6).toUpperCase();
    const printHtml = window.buildThermalReceiptHTML(order, true);

    // Hidden iframe for printing without UI reload
    let printFrame = document.getElementById('thermal-print-frame');
    if (!printFrame) {
        printFrame = document.createElement('iframe');
        printFrame.id = 'thermal-print-frame';
        printFrame.style.position = 'fixed';
        printFrame.style.right = '0';
        printFrame.style.bottom = '0';
        printFrame.style.width = '0';
        printFrame.style.height = '0';
        printFrame.style.border = 'none';
        document.body.appendChild(printFrame);
    }

    const doc = printFrame.contentWindow.document;
    doc.open();
    doc.write(printHtml);
    doc.close();

    setTimeout(() => {
        printFrame.contentWindow.focus();
        printFrame.contentWindow.print();
        if (typeof window.showAdminToast === 'function') {
            window.showAdminToast(`🖨️ Thermal receipt sent to printer for #${shortId}!`, 'info');
        }
    }, 250);
};

// ==========================================================================
// THERMAL BILLING & PRINT STATION (SPLIT-VIEW HUB CONTROLLER)
// ==========================================================================
window.openThermalBillingStation = async function(orderIdToSelect = null) {
    // Open modal
    window.openModal('modal-thermal-billing-hub');

    // Reset search input
    const searchInput = document.getElementById('thermal-station-search-input');
    if (searchInput) searchInput.value = '';

    // If cached orders empty, try fetching live orders
    if (!window.cachedOrders || window.cachedOrders.length === 0) {
        try {
            const authPin = sessionStorage.getItem('adminPin') || localStorage.getItem('adminPin') || '1234';
            const res = await fetch(`${API_URL}/orders`, {
                headers: { 'x-admin-pin': authPin, 'x-pin': authPin }
            });
            const data = await res.json();
            window.cachedOrders = data.orders || (Array.isArray(data) ? data : []);
        } catch(e) {
            console.warn('Could not refresh orders for thermal station:', e);
        }
    }

    const orders = window.cachedOrders || [];
    window.renderThermalStationOrdersList(orders);

    // Auto-select requested order or the top latest order
    let targetId = orderIdToSelect;
    if (!targetId && orders.length > 0) {
        targetId = orders[0]._id || orders[0].orderId;
    }

    if (targetId) {
        window.selectThermalStationOrder(targetId);
    } else {
        const previewContainer = document.getElementById('thermal-station-receipt-container');
        if (previewContainer) {
            previewContainer.innerHTML = `
                <div style="text-align:center; padding:40px 10px; color:#64748b; font-size:13px; font-family:sans-serif;">
                    No orders available to print. Create an order or wait for customer checkout.
                </div>
            `;
        }
        const printBtn = document.getElementById('thermal-station-print-btn');
        if (printBtn) printBtn.disabled = true;
    }
};

window.renderThermalStationOrdersList = function(ordersList = null) {
    const container = document.getElementById('thermal-station-orders-list');
    const countLabel = document.getElementById('thermal-station-count-label');
    if (!container) return;

    const orders = ordersList !== null ? ordersList : (window.cachedOrders || []);
    if (countLabel) {
        countLabel.textContent = `Orders (${orders.length})`;
    }

    if (orders.length === 0) {
        container.innerHTML = `
            <div style="text-align:center; padding:30px 10px; color:#64748b; font-size:13px;">
                🔍 No orders found matching your search.
            </div>
        `;
        return;
    }

    container.innerHTML = orders.map(ord => {
        const ordId = String(ord._id || ord.orderId || '');
        const shortId = (ord.orderId || ord._id || 'LW-ORD').toString().slice(-6).toUpperCase();
        const isSelected = String(window.currentSelectedStationOrderId) === ordId;
        const isTakeaway = String(ord.orderType || '').toLowerCase() === 'takeaway';
        const cleanPhone = String(ord.customerPhone || '').replace(/\D/g, '').slice(-10);
        const grandTotal = Number(ord.finalTotal || ord.total || 0);
        const paymentBadge = window.getAdminOrderPaymentBadge(ord);
        const status = String(ord.status || 'pending').toLowerCase();
        const items = Array.isArray(ord.items) ? ord.items : [];
        const itemsCount = items.reduce((acc, it) => acc + (Number(it.quantity) || 1), 0);
        const dateStr = ord.createdAt 
            ? new Date(ord.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            : '';

        let statusBg = 'rgba(245,158,11,0.2)';
        let statusColor = '#fbbf24';
        let statusText = 'Pending';
        if (status === 'confirmed' || status === 'cooking' || status === 'preparing') {
            statusBg = 'rgba(59,130,246,0.2)'; statusColor = '#60a5fa'; statusText = 'Cooking';
        } else if (status === 'dispatched') {
            statusBg = 'rgba(168,85,247,0.2)'; statusColor = '#c084fc'; statusText = 'Dispatched';
        } else if (status === 'delivered') {
            statusBg = 'rgba(34,197,94,0.2)'; statusColor = '#4ade80'; statusText = 'Delivered';
        } else if (status === 'cancelled') {
            statusBg = 'rgba(239,68,68,0.2)'; statusColor = '#f87171'; statusText = 'Cancelled';
        }

        const borderStyle = isSelected 
            ? 'border: 2px solid #ea580c; background: rgba(234,88,12,0.12); box-shadow: 0 0 12px rgba(234,88,12,0.25);'
            : 'border: 1px solid rgba(255,255,255,0.08); background: #12131b;';

        return `
            <div onclick="window.selectThermalStationOrder('${ordId}')" 
                style="${borderStyle} border-radius:12px; padding:12px 14px; cursor:pointer; transition:all 0.15s ease; display:flex; flex-direction:column; gap:8px;">
                
                <!-- Row 1: ID, Type, Time, Status -->
                <div style="display:flex; justify-content:space-between; align-items:center;">
                    <div style="display:flex; align-items:center; gap:6px;">
                        <span style="font-family:monospace; font-weight:900; font-size:13px; color:#fff; background:rgba(255,255,255,0.08); padding:2px 6px; border-radius:5px;">
                            #${shortId}
                        </span>
                        <span style="font-size:11px; font-weight:700; color:${isTakeaway ? '#38bdf8' : '#a78bfa'};">
                            ${isTakeaway ? '🥡 Takeaway' : '🛵 Delivery'}
                        </span>
                        ${dateStr ? `<span style="font-size:10.5px; color:#94a3b8;">${dateStr}</span>` : ''}
                    </div>
                    <span style="background:${statusBg}; color:${statusColor}; font-size:10.5px; font-weight:800; padding:2px 7px; border-radius:8px;">
                        ${statusText}
                    </span>
                </div>

                <!-- Row 2: Customer Name & Phone -->
                <div style="display:flex; justify-content:space-between; align-items:baseline; font-size:12.5px;">
                    <div style="font-weight:700; color:#f1f5f9; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:180px;">
                        👤 ${ord.customerName || 'Walk-in Customer'}
                    </div>
                    <div style="font-size:11.5px; color:#94a3b8; font-family:monospace;">
                        📞 ${cleanPhone || 'N/A'}
                    </div>
                </div>

                <!-- Row 3: Items Count, Grand Total & Direct Print Button -->
                <div style="display:flex; justify-content:space-between; align-items:center; border-top:1px dashed rgba(255,255,255,0.06); padding-top:6px; margin-top:2px;">
                    <div style="font-size:11.5px; color:#94a3b8;">
                        <span style="color:#fb923c; font-weight:700;">${itemsCount} items</span> • <strong style="color:#fff;">₹${grandTotal}</strong> (${payment})
                    </div>
                    <button type="button" onclick="event.stopPropagation(); window.printThermalReceipt('${ordId}')"
                        style="background:rgba(59,130,246,0.22); color:#60a5fa; border:1px solid rgba(59,130,246,0.4); padding:3px 10px; border-radius:6px; font-size:11px; font-weight:800; cursor:pointer; display:inline-flex; align-items:center; gap:4px; transition:background 0.15s;">
                        <span>🖨️ Print</span>
                    </button>
                </div>

            </div>
        `;
    }).join('');
};

window.selectThermalStationOrder = function(orderId) {
    window.currentSelectedStationOrderId = String(orderId);

    // Re-render list to reflect selection state
    const searchInput = document.getElementById('thermal-station-search-input');
    const query = searchInput ? searchInput.value : '';
    if (query) {
        window.filterThermalStationOrders(query, false);
    } else {
        window.renderThermalStationOrdersList();
    }

    const order = (window.cachedOrders || []).find(o => String(o._id) === String(orderId) || String(o.orderId) === String(orderId));
    const previewContainer = document.getElementById('thermal-station-receipt-container');
    const printBtn = document.getElementById('thermal-station-print-btn');

    if (order && previewContainer) {
        previewContainer.innerHTML = window.buildThermalReceiptHTML(order, false);
        if (printBtn) {
            const shortId = (order.orderId || order._id || 'LW-ORD').toString().slice(-6).toUpperCase();
            printBtn.disabled = false;
            printBtn.innerHTML = `<span>⚡ 🖨️ Print Receipt #${shortId}</span>`;
        }
    } else if (previewContainer) {
        previewContainer.innerHTML = `
            <div style="text-align:center; padding:40px 10px; color:#64748b; font-size:13px; font-family:sans-serif;">
                Order details could not be loaded for preview.
            </div>
        `;
        if (printBtn) printBtn.disabled = true;
    }
};

window.filterThermalStationOrders = function(query, autoSelectFirst = true) {
    const q = String(query || '').trim().toLowerCase();
    const allOrders = window.cachedOrders || [];

    if (!q) {
        window.renderThermalStationOrdersList(allOrders);
        return;
    }

    const filtered = allOrders.filter(ord => {
        const idStr = String(ord.orderId || ord._id || '').toLowerCase();
        const shortId = idStr.slice(-6);
        const name = String(ord.customerName || '').toLowerCase();
        const phone = String(ord.customerPhone || '').toLowerCase();
        const address = String(ord.customerAddress || '').toLowerCase();
        const items = Array.isArray(ord.items) ? ord.items.map(it => String(it.name || '').toLowerCase()).join(' ') : '';

        return idStr.includes(q) || shortId.includes(q) || name.includes(q) || phone.includes(q) || address.includes(q) || items.includes(q);
    });

    window.renderThermalStationOrdersList(filtered);

    // If selected order not in filtered list, pick the first filtered order
    if (autoSelectFirst && filtered.length > 0) {
        const stillInList = filtered.some(o => String(o._id || o.orderId) === String(window.currentSelectedStationOrderId));
        if (!stillInList) {
            window.selectThermalStationOrder(filtered[0]._id || filtered[0].orderId);
        }
    }
};

window.printCurrentStationOrder = function() {
    if (!window.currentSelectedStationOrderId) {
        if (typeof window.showAdminToast === 'function') {
            window.showAdminToast('Please select an order from the list to print', 'warning');
        } else {
            alert('Please select an order from the list to print');
        }
        return;
    }
    window.printThermalReceipt(window.currentSelectedStationOrderId);
};

window.printLatestThermalReceipt = function() {
    // Open the thermal billing station directly so user can review details and print
    window.openThermalBillingStation();
};

// ==========================================================================
// DEDICATED PRINT BILLS & THERMAL HUB CONTROLLER (TAB SECTION)
// ==========================================================================
window.currentSelectedBillingOrderId = null;
window.currentBillingStatusFilter = 'all';

window.renderBillingTab = async function() {
    // If cached orders empty, fetch live orders
    if (!window.cachedOrders || window.cachedOrders.length === 0) {
        try {
            const authPin = sessionStorage.getItem('adminPin') || localStorage.getItem('adminPin') || '1234';
            const res = await fetch(`${API_URL}/orders`, {
                headers: { 'x-admin-pin': authPin, 'x-pin': authPin }
            });
            const data = await res.json();
            window.cachedOrders = data.orders || (Array.isArray(data) ? data : []);
        } catch(e) {
            console.warn('Could not load orders for billing tab:', e);
        }
    }

    const allOrders = window.cachedOrders || [];
    const searchInput = document.getElementById('billing-tab-search-input');
    const q = String(searchInput?.value || '').trim().toLowerCase();

    let filtered = allOrders;

    // Apply status filter
    if (window.currentBillingStatusFilter && window.currentBillingStatusFilter !== 'all') {
        filtered = filtered.filter(o => {
            const st = String(o.status || 'pending').toLowerCase();
            if (window.currentBillingStatusFilter === 'cooking') {
                return st === 'cooking' || st === 'preparing' || st === 'confirmed';
            }
            return st === window.currentBillingStatusFilter;
        });
    }

    // Apply search query filter
    if (q) {
        filtered = filtered.filter(ord => {
            const idStr = String(ord.orderId || ord._id || '').toLowerCase();
            const shortId = idStr.slice(-6);
            const name = String(ord.customerName || '').toLowerCase();
            const phone = String(ord.customerPhone || '').toLowerCase();
            const address = String(ord.customerAddress || '').toLowerCase();
            const items = Array.isArray(ord.items) ? ord.items.map(it => String(it.name || '').toLowerCase()).join(' ') : '';
            return idStr.includes(q) || shortId.includes(q) || name.includes(q) || phone.includes(q) || address.includes(q) || items.includes(q);
        });
    }

    const countLabel = document.getElementById('billing-tab-count-label');
    if (countLabel) {
        countLabel.textContent = `Recent Orders (${filtered.length})`;
    }

    const listContainer = document.getElementById('billing-tab-orders-list');
    if (!listContainer) return;

    if (filtered.length === 0) {
        listContainer.innerHTML = `
            <div style="text-align:center; padding:36px 16px; background:#141520; border-radius:14px; border:1px dashed rgba(255,255,255,0.1);">
                <div style="font-size:32px; margin-bottom:8px;">🔍</div>
                <div style="font-size:14px; font-weight:800; color:#fff;">No Orders Found</div>
                <div style="font-size:12px; color:#94a3b8; margin-top:4px;">No matching orders found under current filter.</div>
            </div>
        `;
        const previewContainer = document.getElementById('billing-tab-receipt-container');
        if (previewContainer) {
            previewContainer.innerHTML = `
                <div style="text-align:center; padding:40px 10px; color:#64748b; font-size:13px; font-family:sans-serif;">
                    No orders matching search to preview
                </div>
            `;
        }
        const printBtn = document.getElementById('billing-tab-print-btn');
        if (printBtn) printBtn.disabled = true;
        return;
    }

    // Determine currently selected order
    if (!window.currentSelectedBillingOrderId || !filtered.some(o => String(o._id || o.orderId) === String(window.currentSelectedBillingOrderId))) {
        window.currentSelectedBillingOrderId = String(filtered[0]._id || filtered[0].orderId);
    }

    listContainer.innerHTML = filtered.map(ord => {
        const ordId = String(ord._id || ord.orderId || '');
        const shortId = (ord.orderId || ord._id || 'LW-ORD').toString().slice(-6).toUpperCase();
        const isSelected = String(window.currentSelectedBillingOrderId) === ordId;
        const isTakeaway = String(ord.orderType || '').toLowerCase() === 'takeaway';
        const cleanPhone = String(ord.customerPhone || '').replace(/\D/g, '').slice(-10);
        const grandTotal = Number(ord.finalTotal || ord.total || 0);
        const paymentBadge = window.getAdminOrderPaymentBadge(ord);
        const status = String(ord.status || 'pending').toLowerCase();
        const items = Array.isArray(ord.items) ? ord.items : [];
        const dateStr = ord.createdAt 
            ? new Date(ord.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            : 'Just now';

        let statusBg = 'rgba(245,158,11,0.2)';
        let statusColor = '#fbbf24';
        let statusText = 'Pending';
        if (status === 'confirmed' || status === 'cooking' || status === 'preparing') {
            statusBg = 'rgba(59,130,246,0.2)'; statusColor = '#60a5fa'; statusText = 'Cooking';
        } else if (status === 'dispatched') {
            statusBg = 'rgba(168,85,247,0.2)'; statusColor = '#c084fc'; statusText = 'Dispatched';
        } else if (status === 'delivered') {
            statusBg = 'rgba(34,197,94,0.2)'; statusColor = '#4ade80'; statusText = 'Delivered';
        } else if (status === 'cancelled') {
            statusBg = 'rgba(239,68,68,0.2)'; statusColor = '#f87171'; statusText = 'Cancelled';
        }

        const itemsSummary = items.map(it => `
            <span style="display:inline-flex; align-items:center; background:rgba(255,255,255,0.06); padding:3px 8px; border-radius:6px; font-size:12px; color:#f1f5f9; border:1px solid rgba(255,255,255,0.08);">
                <strong style="color:#fb923c; margin-right:4px;">${it.quantity || 1}x</strong> ${window.escapeAdminOrderHtml(it.name)}
            </span>
        `).join(' ');

        return `
            <div class="billing-order-card ${isSelected ? 'selected' : ''}" onclick="window.selectBillingTabOrder('${ordId}')" style="cursor:pointer;">
                
                <!-- Row 1: ID, Type, Time, Status -->
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                    <div style="display:flex; align-items:center; gap:8px;">
                        <span style="font-family:monospace; font-size:13.5px; font-weight:900; color:#fff; background:rgba(255,255,255,0.08); padding:3px 8px; border-radius:6px;">
                            #${shortId}
                        </span>
                        <span style="font-size:12px; font-weight:700; color:${isTakeaway ? '#38bdf8' : '#a78bfa'};">
                            ${isTakeaway ? '🥡 Takeaway' : '🛵 Delivery'}
                        </span>
                        <span style="font-size:11.5px; color:#94a3b8;">${dateStr}</span>
                    </div>
                    <span style="background:${statusBg}; color:${statusColor}; font-size:11.5px; font-weight:800; padding:3px 10px; border-radius:12px; border:1px solid ${statusColor}44;">
                        ${statusText}
                    </span>
                </div>

                <!-- Row 2: Customer Contact & Address -->
                <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:8px; font-size:13px;">
                    <div style="min-width:0; flex:1;">
                        <strong style="color:#fff; font-size:13.5px;">${ord.customerName || 'Customer'}</strong>
                        <span style="color:#94a3b8; margin-left:8px; font-family:monospace;">
                            📞 <a href="tel:${cleanPhone}" onclick="event.stopPropagation()" style="color:#38bdf8; text-decoration:none; font-weight:700;">${cleanPhone || 'N/A'}</a>
                        </span>
                        ${!isTakeaway && ord.customerAddress ? `<div style="font-size:12px; color:#cbd5e1; margin-top:2px; word-break:break-word;">📍 ${ord.customerAddress}</div>` : ''}
                        ${ord.notes || ord.deliveryNotes ? `<div style="font-size:11.5px; color:#fbbf24; font-style:italic; margin-top:2px;">📝 Note: ${ord.notes || ord.deliveryNotes}</div>` : ''}
                    </div>
                    <div style="text-align:right; flex-shrink:0;">
                        <div style="font-size:16px; font-weight:900; color:#fff;">₹${grandTotal}</div>
                        <span style="font-size:11px; font-weight:700; color:${paymentBadge.color};">
                            ${paymentBadge.label}
                        </span>
                    </div>
                </div>

                <!-- Row 3: Items Badges -->
                <div style="display:flex; flex-wrap:wrap; gap:6px; background:#0d0e14; padding:8px 10px; border-radius:8px; box-sizing:border-box; width:100%;">
                    ${itemsSummary || '<span style="font-size:12px; color:#64748b;">No items listed</span>'}
                </div>

                <!-- Row 4: 1-Tap Print Button & Preview Button -->
                <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding-top:4px; border-top:1px solid rgba(255,255,255,0.06); flex-wrap:wrap;">
                    <button type="button" class="btn btn-primary btn-sm" onclick="event.stopPropagation(); window.printThermalReceipt('${ordId}')" 
                        style="background:linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%); font-weight:900; font-size:12.5px; padding:7px 18px; border-radius:8px; border:none; cursor:pointer; display:inline-flex; align-items:center; gap:6px; box-shadow:0 3px 12px rgba(37,99,235,0.35);">
                        <span>🖨️ Print Bill Now</span>
                    </button>

                    <button type="button" class="btn btn-secondary btn-sm" onclick="event.stopPropagation(); window.selectBillingTabOrder('${ordId}')" 
                        style="font-size:12px; padding:7px 14px; font-weight:700; border-radius:8px; display:inline-flex; align-items:center; gap:4px;">
                        <span>📄 Preview Receipt →</span>
                    </button>
                </div>

            </div>
        `;
    }).join('');

    // Update receipt preview for currently selected order
    const selectedOrder = allOrders.find(o => String(o._id || o.orderId) === String(window.currentSelectedBillingOrderId));
    const previewContainer = document.getElementById('billing-tab-receipt-container');
    const printBtn = document.getElementById('billing-tab-print-btn');

    if (selectedOrder && previewContainer) {
        previewContainer.innerHTML = window.buildThermalReceiptHTML(selectedOrder, false);
        if (printBtn) {
            const shortId = (selectedOrder.orderId || selectedOrder._id || 'LW-ORD').toString().slice(-6).toUpperCase();
            printBtn.disabled = false;
            printBtn.innerHTML = `<span>⚡ 🖨️ Print Receipt #${shortId}</span>`;
        }
    }
};

window.selectBillingTabOrder = function(orderId) {
    window.currentSelectedBillingOrderId = String(orderId);

    // Update active highlight on cards without full re-render
    document.querySelectorAll('.billing-order-card').forEach(c => {
        c.classList.remove('selected');
    });

    const allOrders = window.cachedOrders || [];
    const selectedOrder = allOrders.find(o => String(o._id || o.orderId) === String(orderId));
    const previewContainer = document.getElementById('billing-tab-receipt-container');
    const printBtn = document.getElementById('billing-tab-print-btn');

    if (selectedOrder && previewContainer) {
        previewContainer.innerHTML = window.buildThermalReceiptHTML(selectedOrder, false);
        if (printBtn) {
            const shortId = (selectedOrder.orderId || selectedOrder._id || 'LW-ORD').toString().slice(-6).toUpperCase();
            printBtn.disabled = false;
            printBtn.innerHTML = `<span>⚡ 🖨️ Print Receipt #${shortId}</span>`;
        }
    }

    // Scroll to preview on mobile if user clicked preview button
    if (window.innerWidth <= 960 && previewContainer) {
        previewContainer.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
};

window.filterBillingTabOrders = function(query) {
    window.renderBillingTab();
};

window.setBillingStatusFilter = function(status, btn) {
    window.currentBillingStatusFilter = status;
    const filterContainer = document.getElementById('billing-tab-status-filters');
    if (filterContainer) {
        filterContainer.querySelectorAll('.order-filter-pill').forEach(p => p.classList.remove('active'));
    }
    if (btn) btn.classList.add('active');
    window.renderBillingTab();
};

window.printCurrentBillingOrder = function() {
    if (!window.currentSelectedBillingOrderId) {
        if (typeof window.showAdminToast === 'function') {
            window.showAdminToast('Please select an order to print', 'warning');
        } else {
            alert('Please select an order to print');
        }
        return;
    }
    window.printThermalReceipt(window.currentSelectedBillingOrderId);
};

// Also apply role UI on initial DOM load if already logged in
document.addEventListener('DOMContentLoaded', () => {
    setTimeout(() => {
        if (typeof window.applyRoleBasedUI === 'function') {
            window.applyRoleBasedUI();
        }
    }, 300);
});
