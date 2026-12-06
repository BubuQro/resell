// Escapa texto antes de insertarlo como HTML (títulos con comillas como 15.6" rompían la tabla)
const escapeHtml = (value) => String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const ADMIN_PLACEHOLDER_IMG = 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="69" height="69"><rect width="69" height="69" fill="#F3F4F4"/>' +
    '<text x="34.5" y="38" font-family="sans-serif" font-size="10" fill="#8A8F8F" text-anchor="middle">Sin foto</text></svg>'
);
window.ADMIN_PLACEHOLDER_IMG = ADMIN_PLACEHOLDER_IMG;

document.addEventListener('DOMContentLoaded', () => {
    const tableBody = document.getElementById('admin-table-body');
    const adminStatusFilter = document.getElementById('admin-status-filter');
    const adminSortSelect = document.getElementById('admin-sort-select');
    const adminSearchInput = document.getElementById('admin-search-input');
    const toastContainer = document.getElementById('admin-toast-container');
    const sortButtons = [...document.querySelectorAll('.th-sort-btn[data-sort-col]')];
    
    let productsList = [];
    let stateData = {};
    const statusTimers = {};

    // ── Pipeline Vine: buscar productos nuevos desde aquí ──────────────
    const pipe = {
        btn: document.getElementById('btn-pipeline'),
        btnText: document.getElementById('btn-pipeline-text'),
        panel: document.getElementById('pipeline-panel'),
        close: document.getElementById('pipeline-close'),
        start: document.getElementById('pipeline-start'),
        stop: document.getElementById('pipeline-stop'),
        publicar: document.getElementById('pipeline-publicar'),
        fase: document.getElementById('pipeline-fase'),
        cuenta: document.getElementById('pipeline-cuenta'),
        bar: document.querySelector('#pipeline-panel .pipeline-bar'),
        fill: document.getElementById('pipeline-bar-fill'),
        mensaje: document.getElementById('pipeline-mensaje'),
        log: document.getElementById('pipeline-log'),
    };
    const FASES = {
        inicio: 'Abriendo Chrome', sesion: 'Verificando sesión de Amazon', escaneo: 'Buscando productos nuevos',
        detalle: 'Descargando fotos y precios', precios: 'Reintentando precios', final: 'Terminando',
    };
    let pipeTimer = null;
    let pipeEstabaCorriendo = false;

    const abrirPanel = (abrir) => {
        if (!pipe.panel) return;
        pipe.panel.hidden = !abrir;
        pipe.btn?.setAttribute('aria-expanded', String(abrir));
        if (abrir) pipe.log.scrollTop = pipe.log.scrollHeight;
    };

    const pintarPipeline = (data) => {
        const p = data.progreso || {};
        const corriendo = !!data.corriendo;
        pipe.start.disabled = corriendo;
        pipe.stop.hidden = !corriendo;
        pipe.publicar.disabled = corriendo;
        pipe.btn.classList.toggle('is-running', corriendo);
        pipe.btnText.textContent = corriendo ? 'Buscando productos…' : 'Buscar productos nuevos';

        let fase = 'Sin ejecutar';
        if (corriendo) fase = FASES[p.fase] || 'En curso';
        else if (p.estado === 'terminado') fase = '✅ Terminado';
        else if (p.estado === 'detenido') fase = '■ Detenido';
        else if (p.estado === 'error') fase = '⚠️ Error';
        pipe.fase.textContent = fase;

        const total = Number(p.total) || 0;
        const actual = Number(p.actual) || 0;
        const pct = total ? Math.round((actual / total) * 100) : (corriendo ? 0 : (p.estado ? 100 : 0));
        const indeterminado = corriendo && !total;
        pipe.bar.classList.toggle('is-indeterminate', indeterminado);
        pipe.fill.style.width = indeterminado ? '' : `${pct}%`;
        pipe.bar.setAttribute('aria-valuenow', String(pct));
        if (corriendo && total) pipe.cuenta.textContent = `${actual} de ${total} · ${pct}%`;
        else if (corriendo && p.fase === 'escaneo') pipe.cuenta.textContent = `${p.nuevos || 0} nuevos encontrados`;
        else pipe.cuenta.textContent = '';
        pipe.mensaje.textContent = p.mensaje || '';

        const lineas = (data.lineas || []).join('\n');
        if (pipe.log.textContent !== lineas) {
            const alFinal = pipe.log.scrollHeight - pipe.log.scrollTop - pipe.log.clientHeight < 30;
            pipe.log.textContent = lineas;
            if (alFinal) pipe.log.scrollTop = pipe.log.scrollHeight;
        }

        if (pipeEstabaCorriendo && !corriendo) {
            const tipo = p.estado === 'error' ? 'error' : 'success';
            showSideToast(p.estado === 'error' ? (p.mensaje || 'La búsqueda falló.') : `Búsqueda terminada: ${p.resumen || ''}`, tipo);
            loadData();  // muestra los productos recién importados
        }
        pipeEstabaCorriendo = corriendo;
    };

    const consultarPipeline = async () => {
        try {
            const res = await fetch('/api/pipeline/status', { cache: 'no-store' });
            if (res.status === 403) {
                pipe.start.disabled = true;
                pipe.publicar.disabled = true;
                pipe.fase.textContent = 'Solo disponible en localhost';
                pipe.mensaje.innerHTML = 'Abre <a href="http://localhost:8000/admin.html">http://localhost:8000/admin.html</a> en la Mac que ejecuta el servidor para buscar productos nuevos.';
                return null;
            }
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();
            pintarPipeline(data);
            clearTimeout(pipeTimer);
            if (data.corriendo) {
                abrirPanel(true);
                pipeTimer = setTimeout(consultarPipeline, 2000);
            }
            return data;
        } catch (err) {
            console.error(err);
            return null;
        }
    };

    if (pipe.btn && pipe.panel) {
        pipe.btn.addEventListener('click', () => {
            const abrir = pipe.panel.hidden;
            abrirPanel(abrir);
            if (abrir) consultarPipeline();
        });
        pipe.close.addEventListener('click', () => abrirPanel(false));

        pipe.start.addEventListener('click', async () => {
            pipe.start.disabled = true;
            try {
                const res = await fetch('/api/pipeline/run', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ publicar: pipe.publicar.checked }),
                });
                const result = await res.json().catch(() => ({}));
                if (!res.ok || result.status !== 'success') {
                    showSideToast(result.message || 'No se pudo iniciar la búsqueda.', 'error');
                } else {
                    showSideToast('Búsqueda iniciada: se abrirá una ventana de Chrome.', 'info');
                    pipeEstabaCorriendo = true;
                }
            } catch (err) {
                console.error(err);
                showSideToast('No hay conexión con el servidor. Inicia server.py e inténtalo de nuevo.', 'error');
            }
            setTimeout(consultarPipeline, 800);
        });

        pipe.stop.addEventListener('click', async () => {
            if (!window.confirm('¿Detener la búsqueda? Lo que ya se importó queda guardado.')) return;
            try {
                const res = await fetch('/api/pipeline/stop', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: '{}',
                });
                const result = await res.json().catch(() => ({}));
                showSideToast(result.message || 'Deteniendo…', res.ok ? 'info' : 'error');
            } catch (err) {
                console.error(err);
            }
            setTimeout(consultarPipeline, 800);
        });

        // Si ya hay una búsqueda en curso (p. ej. se recargó la página), mostrarla
        consultarPipeline();
    }

    const syncSortHeaders = () => {
        const sortVal = adminSortSelect ? adminSortSelect.value : 'default';
        const [activeCol, activeDir] = sortVal.includes('-') ? sortVal.split('-') : ['', ''];
        sortButtons.forEach((btn) => {
            const th = btn.closest('th');
            const icon = btn.querySelector('.th-sort-icon');
            const isMatch = btn.dataset.sortCol === activeCol;
            if (th) {
                th.setAttribute('aria-sort', isMatch ? (activeDir === 'asc' ? 'ascending' : 'descending') : 'none');
            }
            if (icon) {
                icon.textContent = isMatch ? (activeDir === 'asc' ? '↑' : '↓') : '↕';
            }
        });
    };

    if (adminStatusFilter) adminStatusFilter.addEventListener('change', () => renderAdminTable());
    if (adminSortSelect) {
        adminSortSelect.addEventListener('change', () => {
            syncSortHeaders();
            renderAdminTable();
        });
    }
    sortButtons.forEach((btn) => {
        btn.addEventListener('click', () => {
            if (!adminSortSelect) return;
            const col = btn.dataset.sortCol;
            const current = adminSortSelect.value;
            let next = `${col}-asc`;
            if (current === `${col}-asc`) next = `${col}-desc`;
            else if (current === `${col}-desc`) next = 'default';
            adminSortSelect.value = next;
            syncSortHeaders();
            renderAdminTable();
        });
    });
    if (adminSearchInput) adminSearchInput.addEventListener('input', () => renderAdminTable());

    // Muestra un aviso flotante a un costado que desaparece solo sin requerir clic
    // action = { label, onClick }: botón opcional (p. ej. "Deshacer"). Es solo un atajo:
    // la misma acción siempre está disponible en la fila del producto.
    const showSideToast = (message, type = 'success', action = null) => {
        if (!toastContainer) return;
        const toast = document.createElement('div');
        toast.className = `admin-side-toast ${type === 'error' ? 'error' : (type === 'info' ? 'info' : '')}`;
        let icon = '✅';
        if (type === 'error') icon = '⚠️';
        if (type === 'info') icon = '⏳';
        toast.innerHTML = `<span aria-hidden="true">${icon}</span><span>${escapeHtml(message)}</span>`;

        const dismiss = () => {
            toast.style.opacity = '0';
            toast.style.transform = 'translateX(20px)';
            setTimeout(() => toast.remove(), 250);
        };

        let timer;
        const schedule = (ms) => { clearTimeout(timer); timer = setTimeout(dismiss, ms); };

        if (action) {
            toast.classList.add('has-action');
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'toast-action';
            btn.textContent = action.label;
            btn.addEventListener('click', () => { dismiss(); action.onClick(); });
            toast.append(btn);
            // No cerrar mientras el foco o el puntero estén en el aviso
            toast.addEventListener('focusin', () => clearTimeout(timer));
            toast.addEventListener('focusout', () => schedule(3000));
            toast.addEventListener('pointerenter', () => clearTimeout(timer));
            toast.addEventListener('pointerleave', () => schedule(3000));
        }

        toastContainer.appendChild(toast);
        schedule(action ? 7000 : 2500);
    };

    // ---------- Contadores (también filtran la tabla) ----------
    const summaryButtons = [...document.querySelectorAll('.summary-btn[data-filter]')];
    const updateSummary = () => {
        let noPrice = 0, available = 0, sold = 0;
        productsList.forEach(p => {
            const st = stateData[p.id] || {};
            const hasPrice = st.precio !== undefined && st.precio !== null && String(st.precio).trim() !== '';
            if (st.vendido === true) sold++;
            else { available++; if (!hasPrice) noPrice++; }
        });
        const set = (id, n) => { const el = document.getElementById(id); if (el) el.textContent = n; };
        set('count-no-price', noPrice);
        set('count-available', available);
        set('count-sold', sold);
        set('count-all', productsList.length);
        const warn = document.querySelector('.summary-btn[data-filter="no-price"]');
        if (warn) warn.classList.toggle('is-warning', noPrice > 0);
        const current = adminStatusFilter ? adminStatusFilter.value : 'all';
        summaryButtons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.filter === current)));
    };
    summaryButtons.forEach(btn => btn.addEventListener('click', () => {
        if (adminStatusFilter) adminStatusFilter.value = btn.dataset.filter;
        renderAdminTable();
    }));

    // Muestra el indicador de guardado justo al costado del input/botón de la fila
    const showInlineRowStatus = (id, text, type = 'success', autoHide = true) => {
        const badge = document.getElementById(`save-status-${id}`);
        if (!badge) return;

        if (statusTimers[id]) {
            clearTimeout(statusTimers[id]);
        }

        badge.textContent = text;
        badge.className = `inline-save-status visible ${type}`;

        if (autoHide) {
            statusTimers[id] = setTimeout(() => {
                badge.classList.remove('visible');
            }, 2200);
        }
    };

    const loadData = async () => {
        try {
            // Load base products
            const prodRes = await fetch('data/productos.json');
            const data = await prodRes.json();
            
            if (Array.isArray(data)) {
                productsList = data;
            } else if (data.productos && Array.isArray(data.productos)) {
                productsList = data.productos;
            } else {
                for (const key in data) {
                    if (Array.isArray(data[key])) {
                        productsList = data[key];
                        break;
                    }
                }
            }

            // Load states and prices
            try {
                const stateRes = await fetch('data/estado_productos.json');
                if(stateRes.ok) {
                    stateData = await stateRes.json();
                }
            } catch(e) {
                console.log("No se pudo cargar estado_productos.json (puede que esté vacío o no exista aún).");
            }

            renderAdminTable();

        } catch (error) {
            console.error('Error:', error);
            tableBody.innerHTML = `<tr><td colspan="7" style="color:red">Error al cargar los datos</td></tr>`;
        }
    };

    const parsePriceValue = (id) => {
        const raw = stateData[id] ? stateData[id].precio : null;
        if (raw === undefined || raw === null || String(raw).trim() === '') return null;
        const num = Number(String(raw).replace(/[^0-9.-]/g, ''));
        return Number.isFinite(num) && num >= 0 ? num : null;
    };

    const parseAmazonPriceValue = (id) => {
        const raw = stateData[id] ? stateData[id].amazon_precio : null;
        if (!raw || String(raw).trim() === '' || String(raw).trim() === '---') return null;
        const num = Number(String(raw).replace(/[^0-9.]/g, ''));
        return Number.isFinite(num) && num > 0 ? num : null;
    };

    const parseFolioValue = (id) => {
        const raw = stateData[id] && stateData[id].folio !== undefined && stateData[id].folio !== null
            ? String(stateData[id].folio).trim().replace(/^#+/, '').trim()
            : '';
        if (!raw) return null;
        const num = Number(raw);
        return Number.isFinite(num) ? { num, raw } : { num: null, raw };
    };

    const renderAdminTable = () => {
        tableBody.innerHTML = '';
        updateSummary();
        
        let filteredList = [...productsList];
        
        // Filter by text
        const query = adminSearchInput ? adminSearchInput.value.toLowerCase().trim() : '';
        if (query) {
            filteredList = filteredList.filter(p => {
                const folio = stateData[p.id] && stateData[p.id].folio ? String(stateData[p.id].folio).toLowerCase() : '';
                return String(p.titulo || '').toLowerCase().includes(query) ||
                    String(p.id || '').toLowerCase().includes(query) ||
                    folio === query;
            });
        }

        // Filter by status
        const statusVal = adminStatusFilter ? adminStatusFilter.value : 'all';
        if (statusVal !== 'all') {
            filteredList = filteredList.filter(p => {
                const state = stateData[p.id] || {};
                const isSold = state.vendido === true;
                const hasPrice = state.precio !== undefined && state.precio !== null && String(state.precio).trim() !== '';

                if (statusVal === 'available') return !isSold;
                if (statusVal === 'sold') return isSold;
                if (statusVal === 'no-price') return !isSold && !hasPrice;
                return true;
            });
        }

        // Sort (los productos sin folio/precio siempre quedan al final)
        const sortVal = adminSortSelect ? adminSortSelect.value : 'default';
        if (sortVal !== 'default') {
            filteredList.sort((a, b) => {
                if (sortVal === 'name-asc' || sortVal === 'name-desc') {
                    const cmp = String(a.titulo || '').localeCompare(String(b.titulo || ''), 'es', { sensitivity: 'base' });
                    return sortVal === 'name-asc' ? cmp : -cmp;
                }

                if (sortVal === 'price-asc' || sortVal === 'price-desc') {
                    const pa = parsePriceValue(a.id);
                    const pb = parsePriceValue(b.id);
                    if (pa === null && pb === null) return 0;
                    if (pa === null) return 1;
                    if (pb === null) return -1;
                    return sortVal === 'price-asc' ? pa - pb : pb - pa;
                }

                if (sortVal === 'amazon-asc' || sortVal === 'amazon-desc') {
                    const aa = parseAmazonPriceValue(a.id);
                    const ab = parseAmazonPriceValue(b.id);
                    if (aa === null && ab === null) return 0;
                    if (aa === null) return 1;
                    if (ab === null) return -1;
                    return sortVal === 'amazon-asc' ? aa - ab : ab - aa;
                }

                if (sortVal === 'folio-asc' || sortVal === 'folio-desc') {
                    const fa = parseFolioValue(a.id);
                    const fb = parseFolioValue(b.id);
                    if (!fa && !fb) return 0;
                    if (!fa) return 1;
                    if (!fb) return -1;
                    let cmp = 0;
                    if (fa.num !== null && fb.num !== null) {
                        cmp = fa.num - fb.num;
                    } else if (fa.num !== null) {
                        cmp = -1;
                    } else if (fb.num !== null) {
                        cmp = 1;
                    } else {
                        cmp = fa.raw.localeCompare(fb.raw, 'es', { numeric: true, sensitivity: 'base' });
                    }
                    return sortVal === 'folio-asc' ? cmp : -cmp;
                }

                return 0;
            });
        }

        if (filteredList.length === 0) {
            const msg = query
                ? 'Ningún producto coincide con tu búsqueda.'
                : statusVal === 'no-price'
                    ? 'Todos los productos disponibles ya tienen precio.'
                    : 'No hay productos en esta vista.';
            tableBody.innerHTML = `<tr><td colspan="7" style="text-align: center; padding: 28px;">${msg}</td></tr>`;
            return;
        }
        
        const fragment = document.createDocumentFragment();
        filteredList.forEach(product => {
            const { id } = product;
            if (!/^[A-Za-z0-9_-]+$/.test(String(id))) return; // IDs inválidos no se pueden guardar en el servidor
            const titulo = escapeHtml(product.titulo);
            const imageUrl = `images/${id}_01.jpg`;
            const amazonUrl = escapeHtml(/^https?:\/\//i.test(product.url || '') ? product.url : `https://www.amazon.com.mx/dp/${id}`);
            
            const state = stateData[id] || { precio: '', vendido: false, amazon_precio: '' };
            const isSold = state.vendido;
            const amazonPrice = escapeHtml(state.amazon_precio || '---');
            
            // Sugerencia de 20% menos para el placeholder si no tiene precio
            let placeholderPrice = "0";
            if (state.amazon_precio) {
                const cleanedAmz = Number(String(state.amazon_precio).replace(/[^0-9.]/g, ''));
                if (!isNaN(cleanedAmz) && cleanedAmz > 0) {
                    placeholderPrice = Math.round(cleanedAmz * 0.8);
                }
            }
            
            const tr = document.createElement('tr');
            
            tr.innerHTML = `
                <td>
                    <a href="${amazonUrl}" target="_blank" rel="noopener noreferrer" class="admin-thumbnail-link" title="Ver foto y producto en Amazon">
                        <img src="${imageUrl}" alt="" class="admin-thumbnail" width="69" height="69" loading="lazy" decoding="async" onerror="this.remove()">
                    </a>
                </td>
                <td class="product-cell" title="${titulo}">
                    <a href="${amazonUrl}" target="_blank" rel="noopener noreferrer" class="admin-product-link" title="Abrir ficha en Amazon: ${titulo}">
                        <span class="product-asin-tag"><strong>${id}</strong> <span style="font-size: 0.75rem;">↗</span></span><br>
                        <small class="product-link-title">${titulo}</small>
                    </a>
                </td>
                <td>
                    <span class="status-badge ${isSold ? 'status-sold' : 'status-available'}" id="badge-${id}">
                        ${isSold ? 'Vendido' : 'Disponible'}
                    </span>
                </td>
                <td style="font-weight: 600; color: #64748b;">
                    ${amazonPrice}
                </td>
                <td>
                    <input type="text" class="price-input" id="folio-${id}" value="${escapeHtml(state.folio || '')}" placeholder="#Lote" style="width: 80px;" aria-label="Folio de ${titulo}" title="Presiona Enter para guardar">
                </td>
                <td>
                    <div class="price-cell-wrap">
                        <input type="number" step="1" class="price-input" id="price-${id}" value="${state.precio !== undefined && state.precio !== null && state.precio !== '' ? Math.round(Number(state.precio)) : ''}" placeholder="${placeholderPrice}" min="0" inputmode="numeric" aria-label="Tu precio para ${titulo}" title="Escribe el precio y presiona Enter para guardar">
                        <button type="button" class="action-btn save-btn" onclick="saveData('${id}')">Guardar</button>
                        <span class="inline-save-status" id="save-status-${id}" role="status"></span>
                    </div>
                </td>
                <td>
                    <button type="button" class="action-btn toggle-btn ${isSold ? '' : 'is-sold'}" id="toggle-${id}" onclick="toggleSold('${id}')">
                        ${isSold ? 'Marcar disponible' : 'Marcar vendido'}
                    </button>
                </td>
            `;
            
            fragment.appendChild(tr);

            // Auto-guardar al presionar Enter en el campo de precio o de folio
            const priceInputEl = tr.querySelector(`#price-${id}`);
            const folioInputEl = tr.querySelector(`#folio-${id}`);

            const handleEnterKey = (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    window.saveData(id);
                }
            };

            if (priceInputEl) priceInputEl.addEventListener('keydown', handleEnterKey);
            if (folioInputEl) folioInputEl.addEventListener('keydown', handleEnterKey);
        });
        tableBody.appendChild(fragment);
    };

    window.saveData = async (id) => {
        const priceInput = document.getElementById(`price-${id}`);
        const folioInput = document.getElementById(`folio-${id}`);
        if (!priceInput || !folioInput) return;

        const rawPrice = priceInput.value.trim();
        const newPrice = rawPrice !== '' ? Math.round(Number(rawPrice)) : '';
        const newFolio = folioInput.value.trim();
        
        showInlineRowStatus(id, 'Guardando...', 'saving', false);

        const ok = await updateAPI(id, { precio: newPrice, folio: newFolio });
        if (ok) {
            priceInput.value = newPrice;
            priceInput.classList.add('input-saved-flash');
            setTimeout(() => priceInput.classList.remove('input-saved-flash'), 1200);
            updateSummary();

            showInlineRowStatus(id, '✓ Guardado', 'success', true);
            const priceLabel = newPrice !== '' ? `$${newPrice}` : 'Sin precio';
            const folioLabel = newFolio ? ` • Folio #${newFolio}` : '';
            showSideToast(`Guardado (${id}): ${priceLabel}${folioLabel}`, 'success');
        } else {
            showInlineRowStatus(id, '✕ Error', 'error', true);
        }
    };

    window.toggleSold = async (id, fromUndo = false) => {
        const previous = !!(stateData[id] && stateData[id].vendido);
        const newState = !previous;

        // updateAPI actualiza el estado local solo si el servidor confirmó
        const ok = await updateAPI(id, { vendido: newState });
        if (ok && !fromUndo) {
            showSideToast(`${id} marcado como ${newState ? 'vendido' : 'disponible'}`, 'success', {
                label: 'Deshacer',
                onClick: () => window.toggleSold(id, true),
            });
        } else if (ok) {
            showSideToast(`Listo: ${id} vuelve a estar ${newState ? 'vendido' : 'disponible'}`, 'success');
        }
        renderAdminTable();
    };

    const updateAPI = async (id, dataObj) => {
        dataObj.id = id;
        try {
            const response = await fetch('/api/update', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(dataObj)
            });
            if(!response.ok) throw new Error("Error en servidor");
            
            // update local state cache
            if(!stateData[id]) stateData[id] = {};
            if('precio' in dataObj) stateData[id].precio = dataObj.precio;
            if('vendido' in dataObj) stateData[id].vendido = dataObj.vendido;
            if('folio' in dataObj) stateData[id].folio = dataObj.folio;
            return true;
        } catch(e) {
            console.error(e);
            showSideToast("No se guardó: el servidor no responde. Inicia server.py e inténtalo de nuevo.", "error");
            return false;
        }
    };

    // Botón para actualizar el sitio y subir a Git
    const btnActualizar = document.getElementById('btn-actualizar-sitio');
    const btnSyncIcon = document.getElementById('btn-sync-icon');
    const btnSyncText = document.getElementById('btn-sync-text');

    if (btnActualizar) {
        btnActualizar.addEventListener('click', async () => {
            const confirmed = window.confirm('¿Publicar los cambios en la tienda pública ahora?');
            if (!confirmed) return;

            btnActualizar.disabled = true;
            if (btnSyncIcon) btnSyncIcon.textContent = '⏳';
            if (btnSyncText) btnSyncText.textContent = 'Publicando…';
            showSideToast('Publicando cambios en la tienda…', 'info');

            try {
                const response = await fetch('/api/actualizar_sitio', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({})
                });

                const result = await response.json();
                if (result.status === 'success') {
                    showSideToast('Cambios publicados. La tienda se actualiza en unos minutos.', 'success');
                } else {
                    const msg = result.message || 'No se pudieron publicar los cambios. Revisa la terminal del servidor.';
                    showSideToast(msg, 'error');
                    console.error('Error Git Output:', result.output);
                }
            } catch (err) {
                console.error(err);
                showSideToast('No hay conexión con el servidor. Inicia server.py e inténtalo de nuevo.', 'error');
            } finally {
                btnActualizar.disabled = false;
                if (btnSyncIcon) btnSyncIcon.textContent = '🚀';
                if (btnSyncText) btnSyncText.textContent = 'Publicar cambios';
            }
        });
    }

    loadData();
});
