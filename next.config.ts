import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  /* config options here */
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
  // indicatore di sviluppo (cerchio con «N» in basso a sinistra) disattivato:
  // copriva i contenuti in fondo alla pagina sulla mappa ridisegnata e non
  // esiste in produzione; le anteprime di collaudo restano fedeli
  devIndicators: false,
};

export default nextConfig;
