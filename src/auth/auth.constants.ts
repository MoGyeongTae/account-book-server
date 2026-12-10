import { API_PREFIX } from '../app.setup';

/** refresh 토큰을 담는 httpOnly 쿠키 이름 */
export const REFRESH_COOKIE_NAME = 'refresh_token';

/** refresh 쿠키는 /api/auth 아래 요청에만 실립니다. */
export const REFRESH_COOKIE_PATH = `/${API_PREFIX}/auth`;

export const PASSWORD_MIN_LENGTH = 8;
/** argon2 해시 비용으로 서버를 괴롭히지 못하게 상한을 둡니다. */
export const PASSWORD_MAX_LENGTH = 128;
