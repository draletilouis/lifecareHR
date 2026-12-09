import type {NextConfig} from "next";
const config:NextConfig={serverExternalPackages:["@electric-sql/pglite"],experimental:{cpus:1,serverActions:{bodySizeLimit:"11mb"}},async headers(){return [{source:"/(.*)",headers:[{key:"X-Content-Type-Options",value:"nosniff"},{key:"X-Frame-Options",value:"DENY"}]}]}};export default config;

