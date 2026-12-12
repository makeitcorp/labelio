export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export function download(name: string, parts: BlobPart[], type = "application/octet-stream") {
  const url = URL.createObjectURL(new Blob(parts, { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  // 문서에 붙어 있지 않으면 누르기를 무시하는 브라우저가 있다
  document.body.append(a);
  a.click();
  a.remove();
  // 바로 지우면 내려받기가 시작되기 전에 주소가 사라질 수 있다
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
