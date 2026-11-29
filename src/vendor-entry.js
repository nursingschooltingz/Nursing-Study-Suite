import React from 'react';
import * as ReactDOMClient from 'react-dom/client';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

const g = typeof window !== 'undefined' ? window : globalThis;
g.React = React;
g.ReactDOM = {
  createRoot: ReactDOMClient.createRoot,
  hydrateRoot: ReactDOMClient.hydrateRoot,
};
g.marked = marked;
g.DOMPurify = DOMPurify;
g.pdfjsLib = pdfjsLib;
