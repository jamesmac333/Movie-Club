/**
 * A photo from the night, always shown whole. Portrait phone shots are capped in
 * height and sit on a blurred copy of themselves, rather than being cropped to fit.
 */
export default function GatheringPhoto({ src, alt }: { src: string; alt: string }) {
  return (
    <div className="gathering-photo">
      <img src={src} alt="" aria-hidden="true" className="gathering-photo-backdrop" referrerPolicy="no-referrer" />
      <img src={src} alt={alt} className="gathering-photo-image" referrerPolicy="no-referrer" />
    </div>
  );
}
