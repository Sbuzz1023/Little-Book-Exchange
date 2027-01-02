export function AdminButton({ color, ...props }: { color: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...props} className="font-extrabold text-[12px] text-white disabled:opacity-50"
      style={{ background: color, padding: '7px 18px', borderRadius: 999, border: 'none', cursor: 'pointer', fontFamily: 'inherit' }} />
  )
}
