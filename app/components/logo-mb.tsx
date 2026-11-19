/** Monogramme « MB » de Michaël Barthelex (fond transparent), à la place de l'ancien carré « D ». */
export function LogoMB({ className = 'h-8' }: { className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src="/logo-mb.png" alt="Michaël Barthelex" draggable={false} className={`${className} w-auto flex-none select-none`} />
  );
}
