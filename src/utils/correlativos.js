/**
 * Módulo de Correlativos Oficiales Automáticos para Expedientes de Avalúos
 * Estructura estándar obligatoria: XX-YYYY-00000 (Ej: LR-2026-20001, LR-2026-10059, CV-2026-00024)
 */

export const BASE_START_LEX_ROSAM = 20001;
export const BASE_START_CVERDE = 10051;

/**
 * Obtiene el prefijo oficial para avalúos ordinarios.
 * Según directriz oficial de Aroldo: TODOS los avalúos ordinarios (Lex Rosam y C Verde) llevan prefijo LR-.
 * El prefijo CV- está reservado única y exclusivamente para Certificaciones de Valor.
 */
export function getTenantPrefix(tenantId) {
  return 'LR';
}

/**
 * Obtiene el año actual de 4 dígitos
 */
export function getCurrentYear() {
  return new Date().getFullYear();
}

/**
 * Formatea un número a un string de al menos 5 dígitos con ceros a la izquierda si fuera menor a 10000
 */
export function formatCorrelativoNumber(num) {
  const n = parseInt(num, 10);
  if (isNaN(n) || n < 0) return '20001';
  return n.toString().padStart(5, '0');
}

/**
 * Ensambla el código oficial estandarizado: XX-YYYY-00000
 */
export function buildCodigo(tenantId, number, year = getCurrentYear()) {
  const prefix = getTenantPrefix(tenantId);
  const formattedNum = formatCorrelativoNumber(number);
  return `${prefix}-${year}-${formattedNum}`;
}

/**
 * Extrae de forma robusta el número correlativo de cualquier código (incluso con prefijos antiguos como AVALUO)
 */
export function extractCorrelativoNumber(codigo) {
  if (!codigo || typeof codigo !== 'string') return 0;
  // Extrae el último grupo de dígitos numéricos del código (soporta 3 a 6 dígitos)
  const match = codigo.match(/(\d{3,6})(?!.*\d)/);
  if (match) {
    return parseInt(match[1], 10);
  }
  return 0;
}

/**
 * Determina si un registro corresponde a una Certificación de Valor (serie independiente CV-)
 */
function isCertificacionRecord(item) {
  if (!item) return false;
  return (
    item.tipoAvaluo === 'Certificación de Valor' ||
    item.tipoAvaluo === 'Certificación' ||
    Boolean(item.certificacion)
  );
}

/**
 * Calcula el siguiente correlativo sugerido para una empresa basándose en la lista de avalúos existentes.
 * C Verde inicia en serie 10051+ y Lex Rosam en serie 20001+, verificando globalmente todos los
 * avalúos ordinarios para impedir colisiones entre empresas (ambas usan prefijo LR-).
 */
export function getNextCorrelativoNumber(tenantId, avaluosList = []) {
  const isTargetCV = (tenantId || '').toLowerCase().includes('cverde') || tenantId === 'cv';
  const baseStart = isTargetCV ? BASE_START_CVERDE : BASE_START_LEX_ROSAM;

  if (!Array.isArray(avaluosList) || avaluosList.length === 0) {
    return baseStart;
  }

  // Reunir todos los números de avalúos ordinarios ya ocupados (en ambas empresas) para evitar choques
  const usedNumbers = new Set();

  avaluosList.forEach(item => {
    if (!item || isCertificacionRecord(item)) return;
    const num = extractCorrelativoNumber(item.codigo);
    if (num >= 1000) {
      usedNumbers.add(num);
    }
  });

  // Encontrar el siguiente número disponible a partir de la base correspondiente a la empresa
  let candidate = baseStart;
  while (usedNumbers.has(candidate)) {
    candidate++;
  }

  return candidate;
}

/**
 * Genera el siguiente código completo listo para usar (Ej: LR-2026-20001 o LR-2026-10059)
 */
export function getNextCodigo(tenantId, avaluosList = []) {
  const nextNum = getNextCorrelativoNumber(tenantId, avaluosList);
  return buildCodigo(tenantId, nextNum);
}

/**
 * Control de Concurrencia y Verificación de No-Duplicados al Guardar.
 * Si dos personas intentan guardar con el mismo código o número correlativo (incluso con prefijos
 * históricos como "AVALUO LR-2026-10041"), resuelve de forma atómica el siguiente número libre.
 */
export function resolveUniqueCodigo(desiredCodigo, tenantId, avaluosList = [], currentAvaluoId = null) {
  if (!desiredCodigo || typeof desiredCodigo !== 'string') {
    return {
      codigo: getNextCodigo(tenantId, avaluosList),
      wasConflict: false
    };
  }

  // Normalizar código objetivo
  const cleanDesired = desiredCodigo.trim().toUpperCase();
  const desiredNum = extractCorrelativoNumber(cleanDesired);

  // Verificar si existe conflicto por texto exacto o por número correlativo real de avalúo ordinario
  const hasConflict = avaluosList.some(item => {
    if (!item) return false;
    // Si es el mismo documento que se está editando, no hay conflicto consigo mismo
    if (currentAvaluoId && item.id === currentAvaluoId) return false;
    const existingCode = (item.codigo || '').trim().toUpperCase();
    if (existingCode === cleanDesired) return true;
    if (!isCertificacionRecord(item) && desiredNum >= 1000) {
      const existingNum = extractCorrelativoNumber(existingCode);
      if (existingNum === desiredNum) return true;
    }
    return false;
  });

  if (!hasConflict) {
    return {
      codigo: cleanDesired,
      wasConflict: false
    };
  }

  // Si hubo conflicto (otra persona guardó ese número o ya existía con otro prefijo):
  const prefix = 'LR';
  const year = getCurrentYear();
  const isCV = (tenantId || '').toLowerCase().includes('cverde') || tenantId === 'cv';
  const minBase = isCV ? BASE_START_CVERDE : BASE_START_LEX_ROSAM;
  let candidateNum = Math.max(desiredNum + 1, minBase);

  const existingCodesSet = new Set();
  const existingOrdinaryNumsSet = new Set();

  avaluosList.forEach(it => {
    if (!it || (currentAvaluoId && it.id === currentAvaluoId)) return;
    const code = (it.codigo || '').trim().toUpperCase();
    existingCodesSet.add(code);
    if (!isCertificacionRecord(it)) {
      const n = extractCorrelativoNumber(code);
      if (n >= 1000) existingOrdinaryNumsSet.add(n);
    }
  });

  let newCodigo = `${prefix}-${year}-${formatCorrelativoNumber(candidateNum)}`;
  while (existingCodesSet.has(newCodigo) || existingOrdinaryNumsSet.has(candidateNum)) {
    candidateNum++;
    newCodigo = `${prefix}-${year}-${formatCorrelativoNumber(candidateNum)}`;
  }

  return {
    codigo: newCodigo,
    wasConflict: true,
    previousCodigo: cleanDesired
  };
}

/**
 * Genera el siguiente correlativo automático para Certificaciones de Valor.
 * Nomenclatura obligatoria oficial: XX-YYYY-00000 (Ej: CV-2026-00015, CV-2026-00016, LR-2026-00001)
 * Para C Verde: los números 1 al 14 quedan reservados/disponibles para correcciones de expedientes anteriores.
 * El correlativo automático continúa en 15 (o en el siguiente al máximo existente).
 */
export function getNextCertificacionCodigo(tenantId, avaluosList = []) {
  const isTargetCV = (tenantId || '').toLowerCase().includes('cverde') || tenantId === 'cv';
  const prefix = isTargetCV ? 'CV' : 'LR';
  const year = getCurrentYear();

  const usedNumbers = new Set();
  let maxNumber = 0;

  if (Array.isArray(avaluosList)) {
    avaluosList.forEach(item => {
      if (!item) return;
      // Una certificación de valor es estrictamente un registro de tipo Certificación o que tiene objeto certificacion
      // NUNCA debe incluir avalúos ordinarios (que usan series independientes 10000+)
      const isCert = item.tipoAvaluo === 'Certificación de Valor' || 
                     item.tipoAvaluo === 'Certificación' || 
                     Boolean(item.certificacion);
      
      if (isCert) {
        const isItemCV = item.tenantId === 'cverde' || item.tenantId === 'cv' || (item.codigo && item.codigo.startsWith('CV-'));
        if (isTargetCV === isItemCV) {
          const code = item.codigo || item.numeroReferencia || item.certificacion?.numeroReferencia || '';
          const num = extractCorrelativoNumber(code);
          // Las series de certificaciones son independientes y no deben mezclarse con números de avalúos (> 5000)
          if (num > 0 && num < 5000) {
            usedNumbers.add(num);
            if (num > maxNumber) {
              maxNumber = num;
            }
          }
        }
      }
    });
  }

  let candidate;
  if (isTargetCV) {
    // Si no existe la 15 aún, arranca en 15. Si ya existe la 15 (o superior), continúa en maxNumber + 1.
    const baseMin = 15;
    if (maxNumber < baseMin) {
      candidate = baseMin;
    } else {
      candidate = maxNumber + 1;
    }
    while (usedNumbers.has(candidate)) {
      candidate++;
    }
  } else {
    candidate = 1;
    while (usedNumbers.has(candidate)) {
      candidate++;
    }
  }

  return `${prefix}-${year}-${formatCorrelativoNumber(candidate)}`;
}
