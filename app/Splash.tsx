// The opening animation: the three petals of the mark open, the name follows, then it lifts away.
// It plays every time the app is opened in a new window or tab, and on a refresh. The small script runs before
// anything is painted and skips it when moving between pages of the app, such as coming back from the guide.
// (The referrer cannot tell us that: the app sends none.)
const once =
  "try{var n=performance.getEntriesByType('navigation')[0],r=n&&n.type==='reload',s=sessionStorage.getItem('kn-splash');sessionStorage.setItem('kn-splash','1');if(s&&!r)document.documentElement.classList.add('seen')}catch(e){}";

export default function Splash() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: once }} />
      <div className="splash" aria-hidden="true">
        <svg viewBox="0 0 40 40" width="112" height="112">
          <path d="M18 39C-3 36-3 12 13 3c7-4 13 4 8 11Q9 29 18 39" />
          <path d="M9 32Q15 9 32 6c10-1 10 12-1 15Q16 24 9 32" />
          <path d="M13 30Q25 18 35 29c6 8-4 13-11 8Z" />
        </svg>
        <p className="splash-name">
          <span>kalNahi</span>
        </p>
        <i />
        <p className="splash-line">Kal nahi. Aaj.</p>
      </div>
    </>
  );
}
