"use client";

import { useRef, type MouseEvent } from "react";

const PAYLAH_URL = "https://www.dbs.com.sg/personal/mobile/paylink/index.html?tranRef=UUzrfWuACl";

/** QR code of PAYLAH_URL. If the link changes, remake it: npx qrcode -t svg -e M "<link>" */
const PAYLAH_QR =
  "M4 4.5h7m1 0h2m1 0h1m1 0h1m2 0h1m1 0h4m1 0h1m6 0h7M4 5.5h1m5 0h1m1 0h2m2 0h1m1 0h4m1 0h2m1 0h1m5 0h1m1 0h1m5 0h1M4 6.5h1m1 0h3m1 0h1m1 0h1m4 0h1m2 0h1m2 0h3m3 0h1m4 0h1m1 0h3m1 0h1M4 7.5h1m1 0h3m1 0h1m2 0h1m6 0h2m1 0h3m2 0h2m1 0h2m1 0h1m1 0h3m1 0h1M4 8.5h1m1 0h3m1 0h1m1 0h1m2 0h2m5 0h2m1 0h2m3 0h1m3 0h1m1 0h3m1 0h1M4 9.5h1m5 0h1m2 0h1m2 0h5m3 0h1m2 0h2m1 0h1m3 0h1m5 0h1M4 10.5h7m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h7M13 11.5h6m2 0h3m2 0h1m1 0h4M4 12.5h1m2 0h7m16 0h2m1 0h1m2 0h1m1 0h3M4 13.5h1m2 0h3m1 0h2m1 0h1m1 0h1m1 0h1m1 0h1m1 0h2m7 0h3m1 0h3m1 0h1M6 14.5h2m2 0h2m2 0h4m1 0h2m1 0h1m4 0h1m1 0h3m2 0h5m1 0h1M4 15.5h1m1 0h2m3 0h2m1 0h5m1 0h4m2 0h2m2 0h1m4 0h1m1 0h4M4 16.5h3m2 0h2m6 0h1m1 0h1m3 0h2m9 0h1m2 0h1m2 0h1M4 17.5h2m1 0h1m1 0h1m2 0h1m1 0h3m1 0h3m1 0h1m2 0h3m1 0h5m2 0h2M5 18.5h2m1 0h1m1 0h1m3 0h6m2 0h3m1 0h1m4 0h2m3 0h5M4 19.5h4m3 0h2m2 0h1m1 0h2m1 0h1m2 0h1m2 0h2m2 0h3m1 0h2m1 0h4M6 20.5h2m1 0h3m2 0h1m4 0h1m1 0h4m1 0h1m2 0h1m1 0h1m1 0h2m3 0h2M4 21.5h2m2 0h2m3 0h1m4 0h1m5 0h1m3 0h2m1 0h1m1 0h1m1 0h1M5 22.5h2m1 0h1m1 0h2m1 0h1m1 0h4m1 0h4m2 0h3m2 0h1m2 0h3m3 0h1M5 23.5h2m1 0h1m2 0h1m1 0h1m1 0h6m2 0h2m1 0h2m1 0h1m2 0h2m2 0h1m3 0h1M4 24.5h4m1 0h3m1 0h2m2 0h2m1 0h2m1 0h1m4 0h1m1 0h1m1 0h6M14 25.5h6m1 0h4m1 0h3m1 0h2m1 0h1m2 0h1m1 0h1M7 26.5h2m1 0h4m2 0h4m4 0h1m2 0h1m2 0h2m3 0h1m1 0h1m2 0h1M6 27.5h3m2 0h2m1 0h1m2 0h1m2 0h1m1 0h1m1 0h1m1 0h1m3 0h1m2 0h1m1 0h6M4 28.5h2m2 0h1m1 0h1m1 0h3m4 0h1m1 0h1m2 0h1m2 0h2m2 0h2m1 0h2M4 29.5h1m7 0h1m1 0h1m1 0h2m3 0h3m1 0h1m1 0h1m2 0h3m3 0h3M4 30.5h2m1 0h2m1 0h2m2 0h2m1 0h3m3 0h2m4 0h8m2 0h2M4 31.5h1m1 0h3m2 0h3m2 0h1m3 0h1m1 0h1m10 0h1m1 0h1m1 0h2m1 0h1M4 32.5h1m5 0h1m2 0h1m1 0h1m1 0h1m1 0h2m3 0h1m1 0h13M12 33.5h2m1 0h1m1 0h1m1 0h1m1 0h4m1 0h1m2 0h1m2 0h1m3 0h1m1 0h2M4 34.5h7m1 0h8m1 0h3m3 0h1m4 0h1m1 0h1m1 0h1m3 0h1M4 35.5h1m5 0h1m1 0h1m1 0h1m3 0h3m2 0h2m2 0h6m3 0h1m2 0h2M4 36.5h1m1 0h3m1 0h1m1 0h2m3 0h2m1 0h1m1 0h4m2 0h9M4 37.5h1m1 0h3m1 0h1m1 0h3m1 0h1m1 0h1m4 0h1m1 0h1m1 0h1m1 0h1m4 0h1m5 0h1M4 38.5h1m1 0h3m1 0h1m6 0h1m3 0h1m4 0h4m2 0h2m2 0h1m3 0h1M4 39.5h1m5 0h1m6 0h3m1 0h1m1 0h2m1 0h1m1 0h1m2 0h1m1 0h1m2 0h5M4 40.5h7m1 0h2m4 0h1m1 0h1m1 0h3m2 0h1m4 0h4m1 0h1m2 0h1";

/** Opens the PayLah! link on a phone. On a computer, shows its QR code to scan with a phone. */
export function PayLahButton() {
  const dialog = useRef<HTMLDialogElement>(null);

  function open(event: MouseEvent) {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    event.preventDefault();
    dialog.current?.showModal();
  }

  return (
    <>
      <a className="btn paylah" href={PAYLAH_URL} target="_blank" rel="noopener noreferrer" onClick={open}>
        Buy me a coffee with PayLah!
      </a>
      {/* The content fills the dialog, so a click on the dialog itself is a click outside it. */}
      <dialog ref={dialog} className="popup" aria-labelledby="paylah-title"
        onClick={(event) => event.target === event.currentTarget && event.currentTarget.close()}>
        <div>
          <h2 id="paylah-title">Buy me a coffee</h2>
          <p className="muted">Scan with your phone to pay with PayLah!</p>
          <svg className="qr" viewBox="0 0 45 45" shapeRendering="crispEdges" role="img" aria-label="PayLah! QR code">
            <path fill="#fff" d="M0 0h45v45H0z" />
            <path stroke="#000" d={PAYLAH_QR} />
          </svg>
          <button type="button" className="btn ghost" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </div>
      </dialog>
    </>
  );
}
