let user: string | undefined;
export function setUser(id?: string) {
  user = id;
}
export function currentUser() {
  return user;
}
