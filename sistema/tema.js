(function(){var p='light';try{p=localStorage.getItem('eleva-tema')||'light'}catch(e){}
var t=p==='auto'?((window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches)?'dark':'light'):p;
document.documentElement.setAttribute('data-theme',t);})();
