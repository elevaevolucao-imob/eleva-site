/* Não abre dentro de outro site (moldura/iframe): impede golpe de clique escondido */
(function(){if(window.top!==window.self){document.documentElement.style.display='none';try{window.top.location.replace(window.self.location.href)}catch(e){}}})();
(function(){var p='light';try{p=localStorage.getItem('eleva-tema')||'light'}catch(e){}
var t=p==='auto'?((window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches)?'dark':'light'):p;
document.documentElement.setAttribute('data-theme',t);})();
