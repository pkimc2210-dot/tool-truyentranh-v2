import React from 'react';

const ROYAL_LOGO_SRC =
  '/assets/aistudio/1785545059064_2304848079219154616_1385541070725715070_608f1ee9c8a8444fda8cce1ef026b683_c90c378b.jpg';

interface RoyalEmblemProps {
  className?: string;
  alt?: string;
}

export const RoyalEmblem: React.FC<RoyalEmblemProps> = ({
  className = 'w-10 h-10',
  alt = 'Biểu tượng Ngàn Năm Sông Nile Vẫn Chảy',
}) => {
  return (
    <div
      className={`${className} rounded-full overflow-hidden shrink-0 shadow-sm bg-transparent flex items-center justify-center ring-1 ring-amber-400/50`}
    >
      <img
        src={ROYAL_LOGO_SRC}
        alt={alt}
        draggable={false}
        className="w-full h-full object-cover object-center scale-[1.03] select-none pointer-events-none"
      />
    </div>
  );
};
