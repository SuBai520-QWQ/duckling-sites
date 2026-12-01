(() => {
  const base = new URL(document.currentScript.src);
  const asset = (path) => new URL(path + base.search, base).href;
  const disk = location.protocol === 'file:';
  if (!disk) {
    const preload = document.createElement('link');
    Object.assign(preload, { rel: 'preload', as: 'font', type: 'font/woff2', crossOrigin: 'anonymous', href: asset('fonts/duckling-serif.woff2') });
    document.head.append(preload);
  }
  const style = document.createElement('link');
  Object.assign(style, { rel: 'stylesheet', href: asset(disk ? 'file-type.css' : 'type.css') });
  document.head.append(style);
})();
