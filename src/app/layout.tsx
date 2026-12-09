import "./globals.css";
import type {Metadata} from "next";
export const metadata:Metadata={title:"Lifecare HR | Arua",description:"Lifecare Hospital Arua staff and leave management"};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en"><body>{children}</body></html>}
