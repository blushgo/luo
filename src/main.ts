import './styles/main.css';
import { zhCN } from './content/zh-CN';
import { App } from './ui/app';

const root = document.getElementById('app');
if (root) new App(root, zhCN);
