/** access JWT payload */
export interface AccessTokenPayload {
  /** 사용자 id */
  sub: string;
  email: string;
}

/** JwtAuthGuard를 통과한 요청의 req.user */
export interface AuthUser {
  id: string;
  email: string;
}
