(() => {
    const preference = matchMedia('(prefers-reduced-motion: reduce)');
    const demos = new Map(
        Array.from(document.querySelectorAll('[data-orchard-motion]'), (figure) => [
            figure,
            {
                stage: figure.querySelector('[data-motion-stage]'),
                control: figure.querySelector('[data-motion-control]'),
                label: figure.querySelector('figcaption strong').textContent,
                played: false,
                timer: null,
            },
        ]),
    );

    const playDuration = 3300;

    function setControl(demo, text) {
        demo.control.textContent = text;
        demo.control.setAttribute('aria-label', text + ': ' + demo.label);
    }

    function stop(demo) {
        clearTimeout(demo.timer);
        demo.timer = null;
        demo.stage.removeAttribute('data-motion-playing');
        setControl(demo, demo.played ? 'Replay' : 'Play');
    }

    function play(demo) {
        if (preference.matches) return;
        demo.played = true;
        demo.stage.setAttribute('data-motion-playing', '');
        setControl(demo, 'Stop');
        demo.timer = setTimeout(() => stop(demo), playDuration);
    }

    function refreshPreference() {
        for (const demo of demos.values()) {
            if (preference.matches) stop(demo);
            demo.control.hidden = preference.matches;
        }
    }

    for (const demo of demos.values()) {
        setControl(demo, 'Play');
        demo.control.addEventListener('click', () => {
            if (demo.timer === null) play(demo);
            else stop(demo);
        });
    }

    refreshPreference();
    preference.addEventListener('change', refreshPreference);

    if ('IntersectionObserver' in window) {
        const observer = new IntersectionObserver((entries) => {
            for (const entry of entries) {
                const demo = demos.get(entry.target);
                if (!entry.isIntersecting && demo.timer !== null) stop(demo);
                if (entry.intersectionRatio >= 0.35 && !demo.played) play(demo);
            }
        }, { threshold: [0, 0.35] });

        for (const figure of demos.keys()) observer.observe(figure);
    }
})();
