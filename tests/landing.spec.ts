import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const RED = { light: 'rgb(200, 16, 46)', dark: 'rgb(232, 52, 76)' };

// Las tres versiones de la landing. Cada una tiene su lema, su palabra para "ficticio"
// y su lista de términos prohibidos (potpora del HZZ: nada de precios, "contratá" ni figuras de empresa).
const PAGINAS = [
  { lang: 'es', url: '/', lema: /porque están testeados/, ficticio: /ficticio/i,
    prohibidas: [/precio/i, /contrat[aá]/i, /\bempresa\b/i, /\bS\.A\.?\b/, /\bSAS\b/, /d\.o\.o\./i] },
  { lang: 'en', url: '/en/', lema: /because they are tested/, ficticio: /fictional/i,
    prohibidas: [/\bpric(e|ing)\b/i, /\bhire\b/i, /\bcompany\b/i, /\bLtd\b/, /\bInc\b/, /\bLLC\b/, /d\.o\.o\./i] },
  { lang: 'hr', url: '/hr/', lema: /jer su testirani/, ficticio: /izmišljen/i,
    prohibidas: [/\bcijen/i,/\btvrtk/i, /\bpoduzeć/i, /d\.o\.o\./i] },
] as const;

// El nombre del cliente actual no se escribe en este repo público: lo controla tests/seguridad.spec.ts por hash.
const COMUNES = [/\bdeel\b/i, /USD|U\$S|US\$/, /\$\s?\d/];

for (const p of PAGINAS) {
  test.describe(`${p.lang} · ${p.url}`, () => {
    test.describe('marca', () => {
      for (const scheme of ['light', 'dark'] as const) {
        test(`la primera casilla del logo es roja (${scheme})`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: scheme });
          await page.goto(p.url);
          const fill = await page.locator('[data-testid=logo] rect').first().evaluate((r) => getComputedStyle(r).fill);
          expect(fill).toBe(RED[scheme]);
        });

        test(`el damero de los retratos arranca en rojo (${scheme})`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: scheme });
          await page.goto(p.url);
          const portrait = page.locator('.portrait').first();
          await portrait.scrollIntoViewIfNeeded();
          await page.waitForLoadState('load');
          const box = (await portrait.boundingBox())!;
          // se mira un píxel dentro de la primera casilla (8×8 px), pasando el borde de 1 px
          const shot = await page.screenshot({ clip: { x: box.x + 3, y: box.y + 3, width: 1, height: 1 } });
          const { PNG } = await import('./png.js');
          const px = PNG.firstPixel(shot);
          expect(px.r).toBeGreaterThan(180);
          expect(px.g).toBeLessThan(80);
        });
      }
    });

    test.describe('estructura y contenido', () => {
      test('Colaboradores (ZL-174, ZL-201): la Cámara de Comercio Colombia - Croacia y Lika Resonance, antes de Contacto, enlazan a su web', async ({ page }) => {
        await page.goto(p.url);
        const franja = page.locator('section#colaboradores');
        await expect(franja).toHaveCount(1);
        // Va justo antes de la sección de contacto.
        expect(await franja.evaluate((s) => s.nextElementSibling?.querySelector('form') !== null)).toBe(true);
        // ZL-201: dos colaboradores, cada uno con su web y su logo.
        const colaboradores = [
          { href: 'https://camaracolombiacroacia.org/', alt: /Cámara de Comercio Colombia - Croacia/ },
          { href: 'https://likaresonance.com/', alt: /^Lika Resonance$/ },
        ];
        await expect(franja.locator('a')).toHaveCount(colaboradores.length);
        const altos: number[] = [];
        for (const [i, c] of colaboradores.entries()) {
          const a = franja.locator('a').nth(i);
          await expect(a).toHaveAttribute('href', c.href);
          await expect(a).toHaveAttribute('rel', /noopener/);
          await expect(a.locator('img')).toHaveAttribute('alt', c.alt);
          await a.scrollIntoViewIfNeeded();
          await expect.poll(() => a.locator('img').evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
          altos.push((await a.locator('img').boundingBox())!.height);
        }
        // Ningún logo queda mucho más alto que el otro.
        expect(Math.max(...altos) / Math.min(...altos)).toBeLessThan(1.6);
        // El Ateneo pidió no aparecer (24/11/2026) y el Radar ya no es solo para Sudamérica.
        const texto = await page.locator('main').innerText();
        expect(texto).not.toMatch(/Ateneo|Athenaeum|atene|sudamericana|South American diaspora|južnoameričko/i);
      });

      test('idioma declarado y un solo h1 con el lema', async ({ page }) => {
        await page.goto(p.url);
        await expect(page.locator('html')).toHaveAttribute('lang', p.lang);
        await expect(page.locator('h1')).toHaveCount(1);
        await expect(page.locator('h1')).toContainText(p.lema);
      });

      test('el selector de idioma apunta a las tres versiones y marca la actual', async ({ page }) => {
        await page.goto(p.url);
        const lang = page.locator('header .lang');
        await expect(lang.locator('a')).toHaveCount(3);
        for (const q of PAGINAS) await expect(lang.locator(`a[hreflang="${q.lang}"]`)).toHaveAttribute('href', q.url);
        await expect(lang.locator('a[aria-current="page"]')).toHaveAttribute('hreflang', p.lang);
        for (const q of PAGINAS) await expect(page.locator(`link[rel=alternate][hreflang="${q.lang}"]`)).toHaveAttribute('href', `https://zustrolabs.com${q.url}`);
      });

      test('el equipo son tres personas con su lugar para la foto', async ({ page }) => {
        await page.goto(p.url);
        const team = page.locator('.team li');
        await expect(team).toHaveCount(3);
        await expect(team.locator('h3')).toHaveText(['Jeremías Giglio', 'David Vera', 'Nelson Zalazar']);
        await expect(team.locator('.portrait')).toHaveCount(3);
      });

      test('cuatro productos (asistente, app del dueño, Radar y Kuna) y tres trabajos a medida (ZL-192)', async ({ page }) => {
        await page.goto(p.url);
        await expect(page.locator('.creds')).toHaveCount(0);
        await expect(page.locator('.solutions > li')).toHaveCount(3);
        await expect(page.locator('.solutions .prob')).toHaveCount(3);
        await expect(page.locator('.solutions .sol')).toHaveCount(3);
        await expect(page.locator('.hero .btn-ghost')).toHaveAttribute('href', /#(productos|products|proizvodi)$/);
        await expect(page.locator('.contact-alt #mail')).toHaveText('contact@zustrolabs.com');
        await expect(page.locator('.product')).toHaveCount(0);
        await expect(page.locator('.form-card #form-contacto')).toHaveCount(1);
        await expect(page.locator('#form-contacto [name=mensaje]')).toHaveAttribute('maxlength', '500');
        expect(await page.locator('#form-contacto [name=mensaje]').evaluate((e) => getComputedStyle(e).resize)).toBe('none');
        const casos = page.locator('.case');
        await expect(casos).toHaveCount(4);
        // El asistente de ventas va primero y nombra Instagram; la app del dueño, segunda. Las dos piden una demo por el formulario.
        await expect(casos.nth(0)).toContainText('Instagram');
        await expect(casos.nth(0).locator('.feats li')).toHaveCount(6);
        await expect(casos.nth(1).locator('.feats li')).toHaveCount(5);
        for (const i of [0, 1]) await expect(casos.nth(i).locator('.links a')).toHaveAttribute('href', /^#(contacto|contact|kontakt)$/);
        for (const i of [0, 1]) await expect(casos.nth(i).locator('.phone img')).toHaveCount(3);
        // Kuna muestra su video (ZL-200), en el idioma de la página, con el nombre Kuna y el link kuna.zustrolabs.com
        await expect(casos.nth(3).locator(`video[poster="/assets/video/${p.lang}/promo-kuna-v2.jpg"] source[src="/assets/video/${p.lang}/promo-kuna-v2.mp4"]`)).toHaveCount(1);
        await expect(casos.nth(2).locator('a[href="https://radar.zustrolabs.com"]')).toHaveCount(1);
        await expect(casos.nth(2).locator('video[poster="/assets/radar-home.jpg"]')).toHaveCount(1);
        // El Radar suma fichas todas las semanas: la tarjeta no fija cuántas tiene (quedaría vieja).
        const radar = (await casos.nth(2).locator('.case-body').innerText()).replace(/\s+/g, ' ');
        expect(radar).not.toMatch(/\b\d+\s+(oportunidades|opportunities|prilika|fichas|programas|programmes|programa)\b/i);
        expect(radar).not.toMatch(/descendientes|descent|potomke/i);
        await expect(casos.nth(3).locator('a[href="https://croata.zustrolabs.com"]')).toHaveCount(1);
        // La app de croata se llama Kuna (ZL-130): ni en los productos ni en el pie queda «Šahovnica» ni «versión 21».
        await expect(casos.nth(3).locator('h3')).toContainText('Kuna');
        for (const zona of [page.locator('#productos, #products, #proizvodi'), page.locator('footer')]) {
          await expect(zona).not.toContainText(/Šahovnica|versión 21|version 21|verzija 21|6\.122/);
        }
        await expect(page.locator('footer a[href="https://croata.zustrolabs.com"]')).toHaveText('Kuna');
      });

      test('videos (ZL-96): solo los de su idioma, sin arrancar solos, livianos y con subtítulos en los promos', async ({ page, request }) => {
        await page.goto(p.url);
        const dir = `/assets/video/${p.lang}/`;
        const videos = page.locator('video');
        await expect(videos).toHaveCount(3); // el promo de Zustro, el del Radar y el de Kuna (ZL-200)
        const segundos = { es: /segundos/, en: /seconds/, hr: /sekund/ }[p.lang];
        for (const v of await videos.all()) {
          expect(await v.getAttribute('autoplay')).toBeNull();
          await expect(v).toHaveAttribute('preload', 'none');
          await expect(v).toHaveAttribute('aria-label', segundos);
        }
        const srcs = await page.locator('video source').evaluateAll((els) => els.map((e) => e.getAttribute('src')));
        const tracks = await page.locator('video track').evaluateAll((els) => els.map((e) => ({ src: e.getAttribute('src'), lang: e.getAttribute('srclang'), def: e.hasAttribute('default'), kind: e.getAttribute('kind') })));
        const posters = await page.locator('video').evaluateAll((els) => els.map((e) => e.getAttribute('poster')));
        expect(tracks).toHaveLength(3);
        // los promos ya traen los subtítulos en la imagen: el .vtt queda disponible (lectores de pantalla, botón CC) pero apagado, para no verlos dos veces
        for (const t of tracks) expect(t).toMatchObject({ lang: p.lang, def: false, kind: 'subtitles' });
        for (const src of [...srcs, ...tracks.map((t) => t.src)]) expect(src.startsWith(dir), src).toBe(true);
        for (const src of srcs) {
          const r = await request.get(src);
          expect(r.status(), src).toBe(200);
          // los demos de los productos, hasta 3 MB; los promos, hasta 15 MB (se bajan solo si alguien toca play)
          expect((await r.body()).length, src).toBeLessThan((/demo-/.test(src) ? 3 : 15) * 1024 * 1024);
        }
        for (const t of tracks) {
          const vtt = await (await request.get(t.src)).text();
          expect(vtt.startsWith('WEBVTT'), t.src).toBe(true);
          expect((vtt.match(/\d\d:\d\d:\d\d\.\d{3} --> \d\d:\d\d:\d\d\.\d{3}/g) || []).length, t.src).toBeGreaterThan(5);
        }
        for (const src of posters) expect((await request.get(src)).status(), src).toBe(200);
      });

      test('el botón de modo oscuro cambia el tema y lo recuerda', async ({ page }) => {
        await page.emulateMedia({ colorScheme: 'light' });
        await page.goto(p.url);
        await expect(page.locator('html')).not.toHaveAttribute('data-theme', /./);
        await page.locator('#theme').click();
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
        await page.reload();
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
        await page.locator('#theme').click();
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
        const fondo = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
        expect(fondo).toBe('rgb(255, 255, 255)');
      });

      test('todas las imágenes tienen texto alternativo y los videos, póster', async ({ page }) => {
        await page.goto(p.url);
        for (const img of await page.locator('img').all()) await expect(img).toHaveAttribute('alt', /.+/);
        for (const v of await page.locator('video').all()) await expect(v).toHaveAttribute('poster', /.+/);
      });

      test('el contacto es contact@zustrolabs.com', async ({ page }) => {
        await page.goto(p.url);
        await expect(page.locator('#mail')).toHaveText('contact@zustrolabs.com');
      });

      test('sin precios, sin "contratá" y sin figuras de empresa (potpora HZZ)', async ({ page }) => {
        await page.goto(p.url);
        const texto = await page.evaluate(() => {
          const clon = document.body.cloneNode(true) as HTMLElement;
          clon.querySelectorAll('script, style').forEach((n) => n.remove());
          return clon.innerText;
        });
        for (const re of [...p.prohibidas, ...COMUNES]) expect(texto, `aparece ${re}`).not.toMatch(re);
      });

      test('la sección de productos aclara que las capturas usan datos ficticios', async ({ page }) => {
        await page.goto(p.url);
        await expect(page.locator('#productos .sec-head, #products .sec-head, #proizvodi .sec-head')).toContainText(p.ficticio);
        for (const i of [0, 1]) await expect(page.locator('.case').nth(i).locator('.shots-cap')).toContainText(p.ficticio);
        await expect(page.locator('.hero')).toContainText(p.ficticio);
      });

      test('el formulario marca todos los errores juntos y lleva el foco al primero (ZL-192)', async ({ page }) => {
        await page.goto(p.url);
        const f = page.locator('#form-contacto');
        await f.scrollIntoViewIfNeeded();
        await f.locator('#form-enviar').click();
        for (const n of ['nombre', 'email', 'telefono', 'mensaje']) await expect(f.locator(`[name=${n}]`)).toHaveAttribute('aria-invalid', 'true');
        await expect(f.locator('[name=nombre]')).toBeFocused();
        const texto = await page.locator('#form-error').innerText();
        expect(texto.split(/(?<=\.)\s+/).length).toBeGreaterThanOrEqual(3);
        await f.locator('[name=nombre]').fill('Prueba');
        await f.locator('#form-enviar').click();
        await expect(f.locator('[name=nombre]')).not.toHaveAttribute('aria-invalid', 'true');
        // La primera opción de «Qué necesitás» es el asistente para WhatsApp e Instagram.
        await expect(f.locator('[name=tema] option').first()).toContainText('Instagram');
      });

      test('el formulario de contacto valida y envía', async ({ page }) => {
        await page.goto(p.url);
        const f = page.locator('#form-contacto');
        await f.scrollIntoViewIfNeeded();
        await expect(f).toBeVisible();
        // sin nada → pide el nombre; con nombre y mensaje pero sin contacto → pide correo o teléfono
        await f.locator('#form-enviar').click();
        await expect(page.locator('#form-error')).toBeVisible();
        await f.locator('[name=nombre]').fill('Prueba');
        await f.locator('[name=mensaje]').fill('Quiero un agente de WhatsApp.');
        await f.locator('#form-enviar').click();
        await expect(page.locator('#form-error')).toContainText(/correo|email|e-po/i);
        // con teléfono alcanza: se envía y muestra la confirmación
        let enviado: any = null;
        let pedido: any = null;
        await page.route('**/api/contacto', async (route) => { pedido = route.request(); enviado = pedido.postDataJSON(); await route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); });
        await f.locator('[name=telefono]').fill('+54 341 555 0000');
        await f.locator('#form-enviar').click();
        await expect(page.locator('#form-ok')).toBeVisible();
        // va al Worker propio, del mismo origen, por POST y en JSON
        expect(new URL(pedido.url()).pathname).toBe('/api/contacto');
        expect(new URL(pedido.url()).origin).toBe(new URL(page.url()).origin);
        expect(pedido.method()).toBe('POST');
        expect(pedido.headers()['content-type']).toMatch(/^application\/json/);
        expect(enviado.nombre).toBe('Prueba');
        expect(enviado.telefono).toBe('+54 341 555 0000');
        expect(enviado.idioma).toBe(p.lang);
        expect(enviado.web).toBe('');
        expect(typeof enviado.t).toBe('number');
        // nada de lo escrito queda en la dirección de la página
        expect(page.url()).not.toMatch(/Prueba|555|\?/);
      });

      test('si el envío falla, el formulario ofrece el correo con el mensaje armado', async ({ page }) => {
        await page.goto(p.url);
        await page.route('**/api/contacto', (route) => route.fulfill({ status: 502, contentType: 'application/json', body: '{"ok":false,"error":"envio"}' }));
        const f = page.locator('#form-contacto');
        await f.scrollIntoViewIfNeeded();
        await f.locator('[name=nombre]').fill('Prueba');
        await f.locator('[name=email]').fill('prueba@example.com');
        await f.locator('[name=mensaje]').fill('Hola');
        await f.locator('#form-enviar').click();
        await expect(page.locator('#form-fail')).toBeVisible();
        const href = await page.locator('#form-mailto').getAttribute('href');
        expect(href).toMatch(/^mailto:contact@zustrolabs\.com\?subject=/);
        expect(decodeURIComponent(href!)).toContain('Prueba');
      });

      test('el único contacto es el correo', async ({ page }) => {
        await page.goto(p.url);
        await expect(page.locator('#contacto a[href^="http"], #contact a[href^="http"], #kontakt a[href^="http"]')).toHaveCount(0);
        await expect(page.locator('body')).not.toContainText(/whatsapp:\s*\+?\d/i);
      });

      test('los links externos abren en pestaña nueva y sin opener', async ({ page }) => {
        await page.goto(p.url);
        for (const a of await page.locator('a[href^="http"]').all()) {
          await expect(a).toHaveAttribute('target', '_blank');
          await expect(a).toHaveAttribute('rel', /noopener/);
        }
      });

      test('los links internos de la navegación llevan a secciones que existen', async ({ page }) => {
        await page.goto(p.url);
        for (const a of await page.locator('header a[href^="#"], footer a[href^="#"]').all()) {
          const id = (await a.getAttribute('href'))!.slice(1);
          await expect(page.locator(`#${id}`), `falta #${id}`).toHaveCount(1);
        }
      });
    });

    test.describe('pantalla', () => {
      for (const width of [320, 360, 390, 768, 1024, 1280, 1920]) {
        test(`sin scroll horizontal a ${width}px`, async ({ page }) => {
          await page.setViewportSize({ width, height: 900 });
          await page.goto(p.url);
          const sobra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
          expect(sobra).toBeLessThanOrEqual(0);
        });
      }

      test('en celular los botones y links sueltos miden al menos 24 px (WCAG 2.5.8) y la letra no baja de 12,5 px', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(p.url);
        const r = await page.evaluate(() => {
          const visible = (e: Element) => { const b = e.getBoundingClientRect(); const cs = getComputedStyle(e); return b.width > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' && !e.closest('.hp, [hidden], nav:not(.open)'); };
          // los links dentro de una oración quedan exceptuados por la norma
          const enTexto = (e: Element) => e.tagName === 'A' && !!e.closest('p, li span, .talks li');
          const chicos = [...document.querySelectorAll('a, button, input, select, textarea, summary')].filter((e) => visible(e) && !enTexto(e))
            .filter((e) => { const b = e.getBoundingClientRect(); return b.height < 23.5 || b.width < 23.5; })
            .map((e) => `${e.tagName} «${(e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 24)}» ${Math.round(e.getBoundingClientRect().width)}×${Math.round(e.getBoundingClientRect().height)}`);
          const letras = [...document.querySelectorAll('body *')].filter((e) => visible(e) && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()))
            .map((e) => parseFloat(getComputedStyle(e).fontSize));
          return { chicos, min: Math.min(...letras) };
        });
        expect(r.chicos).toEqual([]);
        expect(r.min).toBeGreaterThanOrEqual(12.5); // ZL-192: los rótulos en mono pasaron a .8rem (12,8 px)
      });

      test('en celular la cabecera tiene el menú a la derecha del todo y el modo oscuro a su izquierda', async ({ page }) => {
        for (const width of [320, 390, 430, 768]) {
          await page.setViewportSize({ width, height: 844 });
          await page.goto(p.url);
          const menu = (await page.locator('#menu').boundingBox())!;
          const tema = (await page.locator('#theme').boundingBox())!;
          const logo = (await page.locator('.top .logo').boundingBox())!;
          expect(width - (menu.x + menu.width), `${width}px: margen derecho del menú`).toBeLessThanOrEqual(32);
          expect(tema.x + tema.width, `${width}px: el tema va antes que el menú`).toBeLessThanOrEqual(menu.x);
          expect(logo.x + logo.width, `${width}px: el logo no se pisa con los botones`).toBeLessThan(tema.x);
          expect(menu.width).toBeGreaterThanOrEqual(44); expect(menu.height).toBeGreaterThanOrEqual(44);
        }
      });

      test('en celular el selector de idioma del menú tiene tres botones cómodos que no se pisan', async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 700 });
        await page.goto(p.url);
        await page.locator('#menu').click();
        const cajas = await page.locator('#nav .lang a').evaluateAll((as) => as.map((a) => a.getBoundingClientRect().toJSON()));
        expect(cajas).toHaveLength(3);
        for (const c of cajas) { expect(c.height).toBeGreaterThanOrEqual(44); expect(c.width).toBeGreaterThanOrEqual(60); }
        for (let i = 1; i < 3; i++) expect(cajas[i].left).toBeGreaterThanOrEqual(cajas[i - 1].right);
      });

      test('en celular el menú se cierra con Escape y tocando afuera, y muestra la cruz mientras está abierto', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(p.url);
        const nav = page.locator('#nav');
        await page.locator('#menu').click();
        await expect(page.locator('#menu .x')).toBeVisible();
        await expect(page.locator('#menu .bars')).toBeHidden();
        await page.keyboard.press('Escape');
        await expect(nav).toBeHidden();
        await expect(page.locator('#menu')).toBeFocused();
        await page.locator('#menu').click();
        await expect(nav).toBeVisible();
        await page.mouse.click(200, 800);
        await expect(nav).toBeHidden();
        await expect(page.locator('#menu')).toHaveAttribute('aria-expanded', 'false');
      });

      test('en celular el botón del menú dice si abre o cierra y el foco entra al menú (ZL-192)', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(p.url);
        const btn = page.locator('#menu');
        const abrir = await btn.getAttribute('data-abrir');
        const cerrar = await btn.getAttribute('data-cerrar');
        expect(abrir && cerrar && abrir !== cerrar).toBeTruthy();
        await expect(btn).toHaveAttribute('aria-label', abrir!);
        await btn.click();
        await expect(btn).toHaveAttribute('aria-label', cerrar!);
        await expect(page.locator('#nav a').first()).toBeFocused();
        // El menú lleva a los productos, al Radar y a Kuna.
        for (const id of ['radar', 'kuna']) await expect(page.locator(`#nav a[href="#${id}"]`)).toHaveCount(1);
        await page.keyboard.press('Escape');
        await expect(btn).toHaveAttribute('aria-label', abrir!);
      });

      test('en celular los dos botones del inicio van a lo ancho, uno debajo del otro', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(p.url);
        const [a, b] = await page.locator('.hero .ctas .btn').evaluateAll((bs) => bs.map((x) => x.getBoundingClientRect().toJSON()));
        expect(Math.abs(a.width - b.width)).toBeLessThanOrEqual(1);
        expect(a.width).toBeGreaterThan(390 - 2 * 32);
        expect(b.top).toBeGreaterThan(a.bottom);
      });

      test('en computadora la cabecera sigue igual: menú en línea, sin botón de menú', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 900 });
        await page.goto(p.url);
        await expect(page.locator('#menu')).toBeHidden();
        await expect(page.locator('#nav')).toBeVisible();
        const nav = (await page.locator('#nav').boundingBox())!;
        const tema = (await page.locator('#theme').boundingBox())!;
        expect(nav.x + nav.width).toBeLessThanOrEqual(tema.x);
        const lang = await page.locator('#nav .lang a').first().boundingBox();
        expect(lang!.height).toBeLessThan(40);
      });

      test('en celular el menú se abre y se cierra', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(p.url);
        const nav = page.locator('#nav');
        await expect(nav).toBeHidden();
        await page.locator('#menu').click();
        await expect(nav).toBeVisible();
        await expect(page.locator('#menu')).toHaveAttribute('aria-expanded', 'true');
        await nav.locator('a[href^="#"]').first().click();
        await expect(nav).toBeHidden();
      });

      test('el hero muestra el asistente de ventas y ningún video arranca solo', async ({ page }) => {
        await page.goto(p.url);
        await expect(page.locator('.hero .phone-mock')).toHaveCount(1);
        await expect(page.locator('.hero .phone-mock .msg.flag')).toHaveCount(1);
        await expect(page.locator('video[autoplay]')).toHaveCount(0);
      });
    });

    test.describe('accesibilidad', () => {
      for (const scheme of ['light', 'dark'] as const) {
        test(`sin violaciones graves de axe (${scheme})`, async ({ page }) => {
          // axe mide el estado final: sin animaciones a medio camino
          await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
          await page.goto(p.url);
          const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
          const graves = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
          expect(graves.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
        });
      }
    });
  });
}

// Páginas de apoyo para la exposición: la de QR (/expo/) y la de pantalla grande (/pantalla/). Solo en castellano.
for (const url of ['/expo/', '/pantalla/']) {
  test.describe(`apoyo · ${url}`, () => {
    test('un solo h1, imágenes con alt y la primera casilla del logo roja', async ({ page }) => {
      await page.goto(url);
      await expect(page.locator('html')).toHaveAttribute('lang', 'es');
      await expect(page.locator('h1')).toHaveCount(1);
      for (const img of await page.locator('img').all()) await expect(img).toHaveAttribute('alt', /.+/);
      const fill = await page.locator('[data-testid=logo] rect').first().evaluate((r) => getComputedStyle(r).fill);
      expect([RED.light, RED.dark]).toContain(fill);
    });

    test('sin precios ni figuras de empresa, y los links externos sin opener', async ({ page }) => {
      await page.goto(url);
      const texto = await page.locator('body').innerText();
      for (const re of [...PAGINAS[0].prohibidas, ...COMUNES]) expect(texto, `aparece ${re}`).not.toMatch(re);
      for (const a of await page.locator('a[href^="http"]').all()) {
        await expect(a).toHaveAttribute('target', '_blank');
        await expect(a).toHaveAttribute('rel', /noopener/);
      }
    });

    for (const width of [360, 1280, 1920]) {
      test(`sin scroll horizontal a ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 1080 });
        await page.goto(url);
        const sobra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(sobra).toBeLessThanOrEqual(0);
      });
    }

    test('con "reducir movimiento" ningún video arranca solo', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(url);
      for (const v of await page.locator('video').all()) expect(await v.evaluate((e: HTMLVideoElement) => e.paused)).toBe(true);
    });

    test('sin violaciones graves de axe', async ({ page }) => {
      await page.goto(url);
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
      const graves = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      expect(graves.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
    });
  });
}

// Página 404 (ZL-71): lo que no existe responde 404 con esta página, nunca la portada con 200.
// El servidor local hace lo mismo que Cloudflare Pages con site/404.html.
test.describe('página 404', () => {
  test('una ruta inexistente da 404 con la página de error, no la portada', async ({ page }) => {
    const r = await page.goto('/no-existe');
    expect(r!.status()).toBe(404);
    expect(r!.headers()['content-type']).toMatch(/text\/html/);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1')).toContainText('no existe');
    await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', 'noindex');
    await expect(page.locator('#h-hero')).toHaveCount(0);
    // vuelve a la portada de cada idioma
    for (const href of ['/', '/hr/', '/en/']) await expect(page.locator(`main a[href="${href}"]`)).toHaveCount(1);
  });

  test('un archivo que no existe en /assets/ da 404, nunca 200', async ({ request }) => {
    for (const ruta of ['/assets/no-existe.js', '/assets/no-existe.css', '/en/no-existe/']) {
      expect((await request.get(ruta)).status(), ruta).toBe(404);
    }
  });

  test('carga los estilos aunque la ruta sea profunda (rutas absolutas)', async ({ page }) => {
    await page.goto('/a/b/c/no-existe');
    const fondo = await page.locator('.hero').evaluate((e) => getComputedStyle(e).backgroundColor);
    expect(fondo).not.toBe('rgba(0, 0, 0, 0)');
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`la primera casilla del logo es roja (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto('/no-existe');
      const fill = await page.locator('[data-testid=logo] rect').first().evaluate((r) => getComputedStyle(r).fill);
      expect(fill).toBe(RED[scheme]);
    });
  }

  test('sin scroll horizontal a 360px y sin violaciones graves de axe', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/no-existe');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const graves = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(graves.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  });
});

// Páginas de privacidad, una por idioma: Meta pide su dirección para la app del WhatsApp del estudio.
// Solo dicen lo que hace el código (worker/, asistente/, whatsapp/ y site.js); si eso cambia, se cambian las tres.
const PRIVACIDAD = [
  { lang: 'es', url: '/privacidad/', landing: '/', borrar: /\bBORRAR\b/, persona: /\bPERSONA\b/, link: 'Privacidad', prohibidas: PAGINAS[0].prohibidas },
  { lang: 'en', url: '/en/privacy/', landing: '/en/', borrar: /\bDELETE\b/, persona: /\bPERSON\b/, link: 'Privacy', prohibidas: PAGINAS[1].prohibidas },
  { lang: 'hr', url: '/hr/privatnost/', landing: '/hr/', borrar: /OBRIŠI/, persona: /\bOSOBA\b/, link: 'Privatnost', prohibidas: PAGINAS[2].prohibidas },
] as const;

for (const p of PRIVACIDAD) {
  test.describe(`privacidad · ${p.url}`, () => {
    test('carga, declara su idioma, tiene un solo h1 y el logo lleva a la landing de su idioma', async ({ page }) => {
      const r = await page.goto(p.url);
      expect(r!.status()).toBe(200);
      await expect(page.locator('html')).toHaveAttribute('lang', p.lang);
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.locator('header a.logo')).toHaveAttribute('href', p.landing);
      const fill = await page.locator('[data-testid=logo] rect').first().evaluate((r) => getComputedStyle(r).fill);
      expect([RED.light, RED.dark]).toContain(fill);
      for (const q of PRIVACIDAD) await expect(page.locator(`link[rel=alternate][hreflang="${q.lang}"]`)).toHaveAttribute('href', `https://zustrolabs.com${q.url}`);
    });

    test('el pie de la landing de su idioma la enlaza', async ({ page }) => {
      await page.goto(p.landing);
      await expect(page.locator('footer a', { hasText: p.link })).toHaveAttribute('href', p.url);
    });

    test('nombra contact@, el comando para borrar, el de pedir una persona, los plazos y la fecha', async ({ page }) => {
      await page.goto(p.url);
      const texto = await page.locator('main').innerText();
      expect(texto).toContain('contact@zustrolabs.com');
      expect(texto).toMatch(p.borrar);
      expect(texto).toMatch(p.persona);
      expect(texto).toMatch(/\b90\b/);
      expect(texto).toMatch(/\b30\b/);
      expect(texto).toMatch(/2026/);
      expect(texto).toContain('Instagram'); // ZL-111: los mensajes directos pasan por el mismo asistente
      // solo el correo del estudio, nunca un teléfono
      for (const c of texto.match(/[\w.+-]+@[\w.-]+\w/g) ?? []) expect(c).toBe('contact@zustrolabs.com');
      expect(texto).not.toMatch(/\+?\d[\d\s().-]{8,}\d/);
    });

    test('sin precios ni figuras de empresa (potpora HZZ)', async ({ page }) => {
      await page.goto(p.url);
      const texto = await page.locator('body').innerText();
      for (const re of [...p.prohibidas, ...COMUNES]) expect(texto, `aparece ${re}`).not.toMatch(re);
    });

    test('sin scroll horizontal a 360px y sin violaciones graves de axe', async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 800 });
      await page.goto(p.url);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
      const graves = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      expect(graves.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
    });
  });
}

// Las cabeceras las aplica Cloudflare Pages a partir de site/_headers: se revisa el archivo, no la respuesta local.
test.describe('cabeceras de seguridad (site/_headers)', () => {
  test('la CSP y las cabeceras clave siguen en su lugar', async () => {
    const { readFileSync } = await import('node:fs');
    const h = readFileSync('site/_headers', 'utf8');
    for (const must of [
      "frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self';",
      'Strict-Transport-Security: max-age=31536000', 'X-Content-Type-Options: nosniff', 'X-Frame-Options: DENY',
      '/assets/site.css\n  ! Cache-Control\n  Cache-Control: public, max-age=0, must-revalidate',
    ]) expect(h, `falta ${must}`).toContain(must);
    expect(h).not.toMatch(/unsafe-eval/);
    // ningún origen fuera de la lista acordada en SEGURIDAD.md
    const permitidos = ['https://fonts.googleapis.com', 'https://fonts.gstatic.com', 'https://static.cloudflareinsights.com', 'https://cloudflareinsights.com'];
    for (const o of h.match(/https:\/\/[a-z0-9.-]+/g) ?? []) expect(permitidos, `origen no acordado: ${o}`).toContain(o);
  });
});

test.describe('links en vivo @red', () => {
  const urls = ['https://croata.zustrolabs.com', 'https://radar.zustrolabs.com', 'https://github.com/JeremiasGiglio/radar-croacia'];
  for (const url of urls) {
    test(`${url} responde`, async ({ request }) => {
      const r = await request.get(url, { maxRedirects: 5 });
      expect(r.status()).toBeLessThan(400);
    });
  }
});

// Buscadores (ZL-114): mapa del sitio, robots.txt, www → raíz y los datos de la organización.
test.describe('buscadores (ZL-114)', () => {
  const PUBLICAS = ['/', '/hr/', '/en/', '/privacidad/', '/hr/privatnost/', '/en/privacy/'];

  test('robots.txt deja pasar a todos y apunta al mapa del sitio', async ({ request }) => {
    const r = await request.get('/robots.txt');
    expect(r.status()).toBe(200);
    const t = await r.text();
    expect(t).toMatch(/^User-agent: \*\nAllow: \/\n/);
    expect(t).toContain('Sitemap: https://zustrolabs.com/sitemap.xml');
    expect(t).not.toMatch(/Disallow: \/$/m);
  });

  test('sitemap.xml lista exactamente las páginas públicas, con sus idiomas, y nada de expo ni pantalla', async ({ request, page }) => {
    const r = await request.get('/sitemap.xml');
    expect(r.status()).toBe(200);
    expect(r.headers()['content-type']).toMatch(/xml/);
    const xml = await r.text();
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(locs.sort()).toEqual(PUBLICAS.map((u) => `https://zustrolabs.com${u}`).sort());
    for (const l of locs) expect(l).not.toMatch(/expo|pantalla|404/);
    // cada entrada trae sus alternativas de idioma (es, hr, en) y la portada además x-default
    const entradas = xml.split('<url>').slice(1);
    for (const e of entradas) for (const l of ['es', 'hr', 'en']) expect(e, l).toContain(`hreflang="${l}"`);
    expect(entradas.filter((e) => e.includes('hreflang="x-default"'))).toHaveLength(3);
    // y la canónica de cada página coincide con su <loc>
    for (const u of PUBLICAS) {
      await page.goto(u);
      await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', `https://zustrolabs.com${u}`);
    }
  });

  test('www redirige a la raíz y expo/pantalla siguen fuera de los buscadores', async () => {
    const { readFileSync } = await import('node:fs');
    expect(readFileSync('site/_redirects', 'utf8')).toMatch(/^https:\/\/www\.zustrolabs\.com\/\* https:\/\/zustrolabs\.com\/:splat 301$/m);
    const h = readFileSync('site/_headers', 'utf8');
    for (const ruta of ['/expo/*', '/pantalla/*']) expect(h).toContain(`${ruta}\n  X-Robots-Tag: noindex`);
  });

  for (const p of PAGINAS) {
    test(`${p.lang}: datos de la organización (JSON-LD) honestos y sin palabras prohibidas`, async ({ page }) => {
      await page.goto(p.url);
      const ld = JSON.parse(await page.locator('script[type="application/ld+json"]').innerText());
      expect(ld['@type']).toBe('Organization');
      expect(ld.name).toBe('Zustro Labs');
      expect(ld.url).toBe(`https://zustrolabs.com${p.url}`);
      expect(ld.email).toBe('contact@zustrolabs.com');
      expect(ld.founder?.name).toBe('Jeremías Giglio');
      expect(ld.address?.addressLocality).toBe('Rosario');
      expect(ld).not.toHaveProperty('telephone');
      expect(ld).not.toHaveProperty('aggregateRating');
      expect(ld).not.toHaveProperty('review');
      expect(ld).not.toHaveProperty('priceRange');
      const texto = JSON.stringify(ld);
      for (const re of [...p.prohibidas, ...COMUNES]) expect(texto, `aparece ${re}`).not.toMatch(re);
    });
  }
});
