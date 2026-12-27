import logo from "./assets/satisfai-eye.svg";

type PageLoaderProps = {
  label?: string;
  fullScreen?: boolean;
};

export function PageLoader({ label = "Loading...", fullScreen = false }: PageLoaderProps) {
  return (
    <div
      className={fullScreen ? "satisfai-loader satisfai-loader--screen" : "satisfai-loader"}
      role="status"
      aria-label={label}
    >
      <img src={`${logo}#loading`} alt="" width="172" height="153" />
    </div>
  );
}
