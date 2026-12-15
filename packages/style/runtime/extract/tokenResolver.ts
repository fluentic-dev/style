import { getStyleTokenId, isStyleTokenOverrideData } from '../../builder/token/data';
import type { TokenValueResolver } from '../core/cache/tokenValues';
import { getExtractedTokenOverrideValue } from './token';

export const extractedTokenValueResolver: TokenValueResolver = {
  key: null,
  is: isStyleTokenOverrideData,
  id: getStyleTokenId,
  value: getExtractedTokenOverrideValue,
};
