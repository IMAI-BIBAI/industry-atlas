// 国旗は flag-icons（MIT ライセンス）の SVG を public/assets/flags に置いて使う。
// Windows では絵文字の国旗が表示されないため。使う国の分だけ置き、全世界分は読み込まない。
export function Flag({ code, className = '' }: { code: string; className?: string }) {
  return (
    <img
      src={`${import.meta.env.BASE_URL}assets/flags/${code.toLowerCase()}.svg`}
      alt={code}
      width={16}
      height={12}
      className={`inline-block w-4 h-3 object-cover rounded-[2px] shadow-[0_0_0_1px_rgba(0,0,0,0.12)] ${className}`}
    />
  );
}
