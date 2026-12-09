(() => {
    const preference = matchMedia('(prefers-reduced-motion: reduce)');
    const demos = new Map(Array.from(document.querySelectorAll('[data-figma-motion]'), (figure) => {
        const stage = figure.querySelector('[data-figma-stage]');
        return [stage, {
            stage,
            poster: stage.querySelector('img'),
            control: figure.querySelector('[data-motion-control]'),
            label: figure.querySelector('figcaption strong').textContent,
            duration: Number(figure.dataset.motionDuration),
            loop: figure.hasAttribute('data-motion-loop'),
            played: false,
            attempt: null,
            asset: null,
            assetSource: null,
            timer: null,
        }];
    }));

    function setControl(demo, text) {
        demo.control.textContent = text;
        demo.control.setAttribute('aria-label', text + ': ' + demo.label);
    }

    function stop(demo) {
        clearTimeout(demo.timer);
        demo.timer = null;
        demo.attempt = null;
        demo.stage.removeAttribute('data-motion-active');
        setControl(demo, demo.played ? 'Replay' : 'Play');
    }

    function posterSource(demo) {
        return demo.poster.currentSrc || demo.poster.src;
    }

    async function loadDrawing(source) {
        const response = await fetch(source);
        if (!response.ok) throw new Error('Motion asset is unavailable.');
        const drawing = new DOMParser().parseFromString(await response.text(), 'image/svg+xml').documentElement;
        if (drawing.namespaceURI !== 'http://www.w3.org/2000/svg' || drawing.localName !== 'svg') {
            throw new Error('Motion asset is invalid.');
        }
        return document.importNode(drawing, true);
    }

    async function play(demo) {
        if (preference.matches || demo.attempt) return;
        if (demo.stage.hasAttribute('data-motion-active')) {
            demo.stage.removeAttribute('data-motion-active');
            // Apply the inactive style before starting the same keyframes again.
            demo.stage.getBoundingClientRect();
        }
        const attempt = {};
        demo.attempt = attempt;
        setControl(demo, 'Stop');
        const source = posterSource(demo);
        if (!demo.asset || demo.assetSource !== source) {
            demo.assetSource = source;
            demo.asset = loadDrawing(source);
        }
        const asset = demo.asset;
        try {
            const drawing = await asset;
            if (demo.attempt !== attempt) return;
            if (!drawing.isConnected) {
                demo.stage.querySelector('svg')?.remove();
                demo.stage.append(drawing);
            }
        } catch {
            if (demo.asset === asset) demo.asset = null;
            if (demo.attempt === attempt) stop(demo);
            return;
        }
        demo.played = true;
        demo.stage.setAttribute('data-motion-active', '');
        if (demo.loop) return;
        demo.timer = setTimeout(() => {
            demo.attempt = null;
            demo.timer = null;
            setControl(demo, 'Replay');
        }, demo.duration);
    }

    for (const demo of demos.values()) {
        setControl(demo, 'Play');
        demo.control.hidden = preference.matches;
        demo.control.addEventListener('click', () => {
            if (demo.attempt) stop(demo);
            else play(demo);
        });
        demo.poster.addEventListener('load', () => {
            if (demo.attempt && demo.assetSource !== posterSource(demo)) {
                stop(demo);
                play(demo);
            }
        });
    }

    preference.addEventListener('change', () => {
        for (const demo of demos.values()) {
            if (preference.matches) stop(demo);
            demo.control.hidden = preference.matches;
        }
    });

    if ('IntersectionObserver' in window) {
        const observer = new IntersectionObserver((entries) => {
            for (const entry of entries) {
                const demo = demos.get(entry.target);
                if (!entry.isIntersecting && demo.attempt) stop(demo);
                if (entry.intersectionRatio >= 0.35 && !demo.played) play(demo);
            }
        }, { threshold: [0, 0.35] });

        for (const stage of demos.keys()) observer.observe(stage);
    }
})();
