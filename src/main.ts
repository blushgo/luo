import './styles/main.css';
import { zhCN } from './content/zh-CN';
import { App } from './ui/app';

const root = document.getElementById('app');
if (root) {
  if (new URLSearchParams(location.search).get('mode') === 'industrial') {
    void import('./ui/industrial').then(({ showIndustrial }) =>
      showIndustrial(root, './models/luo-jacquard.glb'),
    );
  } else new App(root, zhCN);
}
