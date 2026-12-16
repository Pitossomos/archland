// Registro de módulos de análise que leem o resultado da compilação.
//
// Contrato de um módulo:
//   {
//     id: 'quantitativos',            // identificador estável
//     title: 'Quantitativos',          // nome exibido
//     status: 'planejado' | 'prévia' | 'estável',
//     description: '…',
//     run(result, ctx) → { html, data } // opcional, recalculado a cada compilação; ou
//     mount(el, ctx) → { update(result) } // interface própria, montada uma vez (ex.: quantitativos.js)
//                                      // result = saída de compilePlan() (js/app/engine.js):
//                                      //   result.model  — describe() oficial (cômodos, portas, janelas,
//                                      //                   quantitativos, lote, zonas…)
//                                      //   result.levels — describe por pavimento (planta com level)
//                                      //   result.pages  — SVG e paredes (pages[].walls) por pavimento
//                                      //   ctx.Arch      — API completa do compilador oficial
//                                      //   ctx.toast, ctx.download, ctx.fileName, ctx.baseName, ctx.persist
//   }
//
// Para criar um módulo: escreva js/modules/<id>.js exportando o objeto acima e
// acrescente-o à lista MODULES. A aba "Módulos" chama run() ou update() a cada compilação.

import { quantitativosModule } from './quantitativos.js';
import { urbanismoModule } from './urbanismo-ui.js';
import { eletricoModule } from './eletrico-ui.js';
import { complementaresModule } from './complementares-ui.js';

export const MODULES = [
  quantitativosModule,
  urbanismoModule,
  eletricoModule,
  complementaresModule,
  {
    id: 'plantas-automaticas',
    title: 'Geração automática de plantas',
    status: 'planejado',
    description: 'Geração de alternativas de planta (código .arch) a partir de um programa de necessidades e do lote, respeitando dimensões mínimas e restrições (keep).',
  },
];
