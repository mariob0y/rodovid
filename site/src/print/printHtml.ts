/**
 * Друкує готову сторінку через вікно друку браузера: там можна вибрати принтер або
 * «Зберегти як PDF». Сторінка живе в невидимому iframe, нікуди не надсилається.
 */
export function printHtml(html: string) {
  const frame = document.createElement('iframe');
  frame.title = 'print';
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  frame.srcdoc = html;
  frame.onload = () => {
    const w = frame.contentWindow;
    if (!w) return frame.remove();
    w.addEventListener('afterprint', () => setTimeout(() => frame.remove(), 0));
    w.focus();
    w.print();
  };
  document.body.append(frame);
}
