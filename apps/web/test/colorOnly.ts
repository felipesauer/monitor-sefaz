/** Os elementos sem texto, ícone nem campo, que só aparecem pela cor do fundo. */
export function colorOnly(container: Element): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>('[style*="background"]')].filter(
    (el) =>
      el.textContent === '' && !el.querySelector('svg, input') && !el.classList.contains('skeleton')
  );
}

/** Os que somem no papel e no alto contraste, por falta da classe `color-mark`. */
export function unmarked(container: Element): string[] {
  return colorOnly(container)
    .filter((el) => !el.closest('.color-mark'))
    .map((el) => el.outerHTML);
}
