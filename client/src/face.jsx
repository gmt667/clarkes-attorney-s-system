// A person's profile photo, or their first letter if they have not added one.
import { useState } from "react";

export function Face({ id, name, size = 32, version = "" }) {
  const src = `/api/photos/${id}${version && `?v=${version}`}`;
  const [failed, setFailed] = useState("");
  const style = { width: size, height: size, fontSize: size * 0.45 };
  return failed === src ? <span className="face" style={style} aria-hidden="true">{String(name || "?").charAt(0).toUpperCase()}</span>
    : <img className="face" style={style} src={src} alt="" onError={() => setFailed(src)} />;
}

/** The middle square of a chosen picture, made small. */
export async function squarePhoto(file, side = 320) {
  const img = await createImageBitmap(file, { imageOrientation: "from-image" });
  const cut = Math.min(img.width, img.height), c = document.createElement("canvas");
  c.width = c.height = side;
  const g = c.getContext("2d");
  g.fillStyle = "#fff";
  g.fillRect(0, 0, side, side);
  g.drawImage(img, (img.width - cut) / 2, (img.height - cut) / 2, cut, cut, 0, 0, side, side);
  img.close();
  return c.toDataURL("image/jpeg", 0.85);
}
